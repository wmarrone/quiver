import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  SAGE_OUTBOUND_PREFIX,
  SUNO_INBOUND_PREFIX,
  SUNO_SPLIT_PREFIX,
  encodeSunoPracticeIdSegment,
  impliedBulkKind,
  inboundRowCountOk,
  isSunoInboundKey,
  nightKeyFromDeliveryId,
  parseSunoVendorFilename,
  practiceFileS3Key,
  resolveSunoInboundKind,
  sunoHeaderLookupKey,
  sunoInboundObjectCreatedPattern,
} from '../sunoFeed.js'

/** Real vendor header lines (column names only — no data, no `_sandbox` reads). */
const REAL_HEADERS: Record<string, string> = {
  patient:
    'patient_created_at,patient_id,patient_full_name,patient_first_name,patient_last_name,patient_primary_phone,clinic_name,practice_id,practice_name,patient_updated_at',
  appointment:
    'patient_id,patient_full_name,clinic_id,appointment_id,appointment_date,practice_id,practice_name,appointment_updated_at',
  sale:
    'sale_id,sale_service_date,patient_id,appointment_id,clinic_id,practice_id,practice_name,sale_updated_at',
  line_item:
    'sale_id,sale_item_id,patient_id,clinic_id,practice_id,practice_name,item_updated_at',
  payment:
    'payment_id,sale_id,sale_item_id,patient_id,practice_id,practice_name,payment_updated_at',
  refund:
    'refund_id,sale_id,sale_item_id,patient_id,practice_id,practice_name,refund_updated_at',
  adjustment:
    'adjustment_id,sale_id,sale_item_id,patient_id,practice_id,practice_name,adjustment_updated_at',
  hearing_aid:
    'Product Id,Patient Id,Patient Name,Hearing Aid,Hearing Aid Type,Ear,Serial Number,Practice Id,Updated At',
}

describe('isSunoInboundKey', () => {
  it('accepts the inbound prefix and rejects Sage and split prefixes', () => {
    expect(isSunoInboundKey(`${SUNO_INBOUND_PREFIX}patient_report_09_02_2026_02_00_00.csv`)).toBe(
      true,
    )
    expect(isSunoInboundKey(`${SUNO_INBOUND_PREFIX}nested/patient_report_09_02_2026_02_00_00.csv`)).toBe(
      true,
    )
    expect(isSunoInboundKey(`${SAGE_OUTBOUND_PREFIX}anything.csv`)).toBe(false)
    expect(isSunoInboundKey(`${SUNO_SPLIT_PREFIX}1/patient/x.csv`)).toBe(false)
  })
})

describe('sunoInboundObjectCreatedPattern', () => {
  it('matches only the inbound prefix', () => {
    const pattern = sunoInboundObjectCreatedPattern('quiver-prod-file-relay')
    expect(pattern.detail.object.key).toEqual([{ prefix: SUNO_INBOUND_PREFIX }])
    expect(pattern.detail.object.key[0]!.prefix.startsWith(SAGE_OUTBOUND_PREFIX)).toBe(false)
    expect(pattern.detail.object.key[0]!.prefix.startsWith(SUNO_SPLIT_PREFIX)).toBe(false)
    expect(SUNO_SPLIT_PREFIX.startsWith(SUNO_INBOUND_PREFIX)).toBe(false)
    expect(SAGE_OUTBOUND_PREFIX.startsWith(SUNO_INBOUND_PREFIX)).toBe(false)
  })

  it('prod EventBridge rule uses the inbound prefix only', () => {
    let dir = process.cwd()
    let tfPath = ''
    for (let i = 0; i < 6; i++) {
      const candidate = path.join(dir, 'infra/envs/prod/suno_split.tf')
      try {
        tfPath = candidate
        readFileSync(candidate)
        break
      } catch {
        dir = path.dirname(dir)
      }
    }
    const tf = readFileSync(tfPath, 'utf8')
    const start = tf.indexOf('event_pattern = jsonencode({')
    const end = tf.indexOf('})', start)
    const pattern = tf.slice(start, end)
    expect(pattern).toContain('prefix = "partners/suno/inbound/"')
    expect(pattern).not.toContain(SAGE_OUTBOUND_PREFIX)
    expect(pattern).not.toContain(SUNO_SPLIT_PREFIX)
  })
})

describe('resolveSunoInboundKind', () => {
  it('resolves each real vendor header line to the filename kind', () => {
    for (const [kind, header] of Object.entries(REAL_HEADERS)) {
      const names = header.split(',')
      expect(
        resolveSunoInboundKind({
          filenameKind: kind as never,
          headerNames: names,
        }),
      ).toEqual({ ok: true, kind })
    }
  })

  it('fails kind_disagreement when appointment headers sit in a patient_report name', () => {
    const names = REAL_HEADERS.appointment!.split(',')
    expect(
      resolveSunoInboundKind({ filenameKind: 'patient', headerNames: names }),
    ).toEqual({ ok: false, reason: 'kind_disagreement', missingHeaders: [] })
    expect(impliedBulkKind(names)).toBe('appointment')
  })

  it('fails unknown_kind when the filename is not a known report', () => {
    expect(
      resolveSunoInboundKind({
        filenameKind: null,
        headerNames: REAL_HEADERS.patient!.split(','),
      }),
    ).toEqual({ ok: false, reason: 'unknown_kind', missingHeaders: [] })
  })

  it('strips CR from header names before verifying the required subset', () => {
    expect(
      resolveSunoInboundKind({
        filenameKind: 'patient',
        headerNames: ['practice_id\r', 'patient_id\r'],
      }),
    ).toEqual({ ok: true, kind: 'patient' })
  })

  it('requires exact Title Case Practice Id on hearing_aid', () => {
    expect(
      resolveSunoInboundKind({
        filenameKind: 'hearing_aid',
        headerNames: ['Product Id', 'Patient Id', 'Hearing Aid', 'practice_id'],
      }),
    ).toEqual({
      ok: false,
      reason: 'kind_disagreement',
      missingHeaders: ['Practice Id'],
    })
  })

  it('still resolves hearing_aid when Title Case Sale Item Id is present', () => {
    expect(
      resolveSunoInboundKind({
        filenameKind: 'hearing_aid',
        headerNames: ['Product Id', 'Patient Id', 'Hearing Aid', 'Practice Id', 'Sale Item Id'],
      }),
    ).toEqual({ ok: true, kind: 'hearing_aid' })
    expect(impliedBulkKind(['Product Id', 'Patient Id', 'Hearing Aid', 'Practice Id', 'Sale Item Id'])).toBe(
      null,
    )
  })
})

describe('parseSunoVendorFilename / nightKey', () => {
  it('reads kind and reorders the vendor stamp to YYYY_MM_DD_HH_MM_SS', () => {
    const parsed = parseSunoVendorFilename(
      `${SUNO_INBOUND_PREFIX}patient_report_09_02_2026_02_00_00.csv`,
    )
    expect(parsed).toEqual({ filenameKind: 'patient', deliveryId: '2026_09_02_02_00_00' })
    expect(nightKeyFromDeliveryId(parsed.deliveryId!)).toBe('2026-09-02')
  })

  it('maps spaced vendor tokens and keeps underscore names working', () => {
    expect(
      parseSunoVendorFilename(
        `${SUNO_INBOUND_PREFIX}uploads/line item/line item_report_09_04_2026_04_02_30.csv`,
      ),
    ).toEqual({ filenameKind: 'line_item', deliveryId: '2026_09_04_04_02_30' })
    expect(
      parseSunoVendorFilename(
        `${SUNO_INBOUND_PREFIX}uploads/hearing aid/hearing aid_report_09_04_2026_04_02_40.csv`,
      ),
    ).toEqual({ filenameKind: 'hearing_aid', deliveryId: '2026_09_04_04_02_40' })
    expect(
      parseSunoVendorFilename(`${SUNO_INBOUND_PREFIX}line_item_report_09_04_2026_04_02_30.csv`),
    ).toEqual({ filenameKind: 'line_item', deliveryId: '2026_09_04_04_02_30' })
    expect(
      parseSunoVendorFilename(`${SUNO_INBOUND_PREFIX}hearing_aid_report_09_04_2026_04_02_40.csv`),
    ).toEqual({ filenameKind: 'hearing_aid', deliveryId: '2026_09_04_04_02_40' })
  })

  it('decodes a percent-encoded space in the basename', () => {
    expect(
      parseSunoVendorFilename(`${SUNO_INBOUND_PREFIX}line%20item_report_09_04_2026_04_02_30.csv`),
    ).toEqual({ filenameKind: 'line_item', deliveryId: '2026_09_04_04_02_30' })
  })

  it('keeps per-file delivery stamps rather than one shared night stamp', () => {
    const lineItem = parseSunoVendorFilename(
      `${SUNO_INBOUND_PREFIX}line item_report_09_04_2026_04_02_30.csv`,
    )
    const patient = parseSunoVendorFilename(
      `${SUNO_INBOUND_PREFIX}patient_report_09_04_2026_04_02_39.csv`,
    )
    expect(lineItem.deliveryId).toBe('2026_09_04_04_02_30')
    expect(patient.deliveryId).toBe('2026_09_04_04_02_39')
    expect(lineItem.deliveryId).not.toBe(patient.deliveryId)
    expect(nightKeyFromDeliveryId(lineItem.deliveryId!)).toBe('2026-09-04')
    expect(nightKeyFromDeliveryId(patient.deliveryId!)).toBe('2026-09-04')
  })

  it('night-keys both stamp orders to the same UTC date', () => {
    expect(nightKeyFromDeliveryId('09_04_2026_04_02_40')).toBe('2026-09-04')
    expect(nightKeyFromDeliveryId('2026_09_04_04_02_40')).toBe('2026-09-04')
  })

  it('maps Title Case headers to lookup keys without changing kind resolve', () => {
    expect(sunoHeaderLookupKey('Practice Id')).toBe('practice_id')
    expect(sunoHeaderLookupKey('Updated At')).toBe('updated_at')
    expect(sunoHeaderLookupKey('patient_updated_at')).toBe('patient_updated_at')
    expect(sunoHeaderLookupKey('patient_updated_at').endsWith('updated_at')).toBe(true)
  })
})

describe('inboundRowCountOk', () => {
  it('fails when inbound rows do not equal assigned + unassigned + malformed', () => {
    expect(
      inboundRowCountOk({ rowCount: 10, assigned: 7, rowsUnassigned: 2, rowsMalformed: 1 }),
    ).toBe(true)
    expect(
      inboundRowCountOk({ rowCount: 10, assigned: 7, rowsUnassigned: 2, rowsMalformed: 0 }),
    ).toBe(false)
  })
})

describe('practiceFileS3Key', () => {
  it('writes under the split prefix with practice id, kind, delivery, and version', () => {
    expect(
      practiceFileS3Key({
        sunoPracticeId: '1333',
        kind: 'patient',
        deliveryId: '2026_09_02_02_00_00',
        versionId: 'v1',
      }),
    ).toBe(`${SUNO_SPLIT_PREFIX}1333/patient/2026_09_02_02_00_00_v1.csv`)
  })

  it('encodes a slash in the practice id so it cannot fork the prefix', () => {
    expect(encodeSunoPracticeIdSegment('a/b')).toBe('a%2Fb')
    expect(
      practiceFileS3Key({
        sunoPracticeId: 'a/b',
        kind: 'patient',
        deliveryId: '2026_09_02_02_00_00',
        versionId: 'v1',
      }),
    ).toBe(`${SUNO_SPLIT_PREFIX}a%2Fb/patient/2026_09_02_02_00_00_v1.csv`)
  })
})
