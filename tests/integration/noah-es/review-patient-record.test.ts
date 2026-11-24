import { expect, it, vi } from 'vitest'
import { generateSlug, requireNoahEsEhrSystem } from '@quiver/types'
import { AppDataSource } from '@api-src/db/data-source'
import {
  NOAH_PATIENT_CHART_STORED_KEYS,
  readNoahPatientChartRow,
} from '@api-src/cdr/adapters/noahEs/noahPatientRecordView'
import { CdrIngestionRun } from '@api-src/entities/CdrIngestionRun'
import { CdrPatient } from '@api-src/entities/CdrPatient'
import { Org } from '@api-src/entities/Org'
import { upsertCdrSourceCapture } from '@api-src/services/cdr/CdrCaptureUpsert'
import { NoahClinicalReviewService } from '@api-src/services/cdr/noahClinicalReviewService'
import { describeDb } from '../setup'

const KEPT = 'chart-record-kept'
const REFUSED = 'chart-record-refused'

/** Values for keys the record must never read. None may appear in the response. */
const NEVER_READ = {
  ssnumber: 'NEVER-READ-NATIONAL-ID',
  Photo: 'NEVER-READ-PHOTO',
  creatorUserAccountId: 'NEVER-READ-CREATOR-ACCOUNT',
  patientId: 'NEVER-READ-PATIENT-ID',
  legacyPatientId: 'NEVER-READ-LEGACY-ID',
  created: 'NEVER-READ-CREATED',
  creatorUserInfo: { name: 'NEVER-READ-CREATOR-INFO' },
}

describeDb('Noah patient record reads only registered chart keys from MySQL', () => {
  it('builds the record from the key-restricted select, and a refused chart reads as not kept', async () => {
    const noahEs = requireNoahEsEhrSystem().code
    const org = await AppDataSource.getRepository(Org).save(
      Object.assign(new Org(), {
        name: `Patient record ${generateSlug()}`,
        type: 2,
        isHipaaCe: true,
        deactivatedAt: null,
        ehrSystem: 1,
        ehrPracticeId: generateSlug(),
      }),
    )
    const run = await AppDataSource.getRepository(CdrIngestionRun).save(
      Object.assign(new CdrIngestionRun(), {
        orgId: org.id,
        slug: generateSlug(),
        ehrSystem: noahEs,
        importMechanism: 2,
        sourceRef: 'patient-record',
        startedAt: new Date(),
        status: 'running',
      }),
    )
    const longComment = 'word '.repeat(500)
    const chart = {
      ...NEVER_READ,
      patientNo: 'TEST-0001',
      // Both casings for one field: camelCase wins.
      salutation: 'Mx',
      Salutation: 'Dr',
      // PascalCase only.
      Title: 'Prof',
      Gender: 2,
      active: true,
      PatientDate: '2024-01-02T15:04:05',
      updated: 'not a timestamp',
      // A JSON null and a missing path both read as not recorded.
      comment: null,
      // An object where text belongs is not displayed.
      address3: { line: 'Unit 1' },
      Other1: longComment,
    }
    const seed = async (guid: string, rawPayload: unknown, hash: string, omitted?: string[]) => {
      const capture = await upsertCdrSourceCapture(AppDataSource.manager, {
        orgId: org.id,
        ehrSystem: noahEs,
        ehrRecordKind: 'patient',
        ehrRecordId: guid,
        payloadHash: hash.repeat(64),
        hashVersion: 1,
        rawPayload,
        ...(omitted != null ? { omittedPaths: omitted } : {}),
        runId: run.id,
      })
      return AppDataSource.getRepository(CdrPatient).save(
        Object.assign(new CdrPatient(), {
          orgId: org.id,
          sourceCaptureId: capture.captureId,
          ehrSystem: noahEs,
          ehrId: guid,
          noahPatientGuid: guid,
          givenName: 'Test',
          familyName: 'Patient',
          dateOfBirth: '1980-01-01',
          phone: null,
          deactivatedAt: null,
        }),
      )
    }
    const kept = await seed(KEPT, chart, 'a', ['referral'])
    const refused = await seed(REFUSED, null, 'b')
    const service = new NoahClinicalReviewService(AppDataSource)

    // Keep the raw row of the service's own chart select, as the driver returns it.
    const rawRows: Array<{ refused: unknown; omittedPaths: unknown; chart: unknown } | undefined> =
      []
    const queryRow = service.queryPatientChartRow.bind(service)
    const spy = vi
      .spyOn(service, 'queryPatientChartRow')
      .mockImplementation(async (orgId, noahEsCode, guid) => {
        const raw = await queryRow(orgId, noahEsCode, guid)
        rawRows.push(raw)
        return raw
      })
    const keptDetail = await service.detail({ orgId: org.id, slug: kept.slug }).finally(() => {
      spy.mockRestore()
    })
    expect(keptDetail.ok).toBe(true)
    if (!keptDetail.ok) return
    const record = new Map(keptDetail.body.record.map((field) => [field.field, field.value]))
    expect(record.get('FirstName')).toEqual({ kind: 'text', text: 'Test' })
    expect(record.get('BirthDate')).toEqual({ kind: 'date', date: '1980-01-01' })
    expect(record.get('PatientNo')).toEqual({ kind: 'text', text: 'TEST-0001' })
    expect(record.get('Salutation')).toEqual({ kind: 'text', text: 'Mx' })
    expect(record.get('Title')).toEqual({ kind: 'text', text: 'Prof' })
    expect(record.get('Gender')).toEqual({ kind: 'enum', text: 'Female' })
    expect(record.get('Active')).toEqual({ kind: 'boolean', value: true })
    expect(record.get('PatientDate')).toEqual({ kind: 'datetime', at: '2024-01-02T15:04:05.000Z' })
    expect(record.get('Updated')).toEqual({ kind: 'not_displayed', reason: 'unsupported_shape' })
    expect(record.get('Comment')).toEqual({ kind: 'not_recorded' })
    expect(record.get('HomePhone')).toEqual({ kind: 'not_recorded' })
    expect(record.get('Address3')).toEqual({ kind: 'not_displayed', reason: 'unsupported_shape' })
    expect(record.get('Referral')).toEqual({ kind: 'not_displayed', reason: 'too_long' })
    expect(record.get('Other1')).toMatchObject({ kind: 'text', shortened: true })
    expect(record.get('PatientCategories')).toEqual({
      kind: 'not_displayed',
      reason: 'not_received',
    })
    for (const absent of ['Ssnumber', 'Photo', 'CreatorUserAccountId']) {
      expect(record.has(absent as never)).toBe(false)
    }
    const body = JSON.stringify(keptDetail.body)
    expect(body).not.toContain('NEVER-READ')

    // The select itself returns only registered keys, whichever form the driver hands back.
    const row = rawRows.find(
      (raw): raw is { refused: unknown; omittedPaths: unknown; chart: unknown } =>
        raw != null && typeof raw === 'object' && 'chart' in raw,
    )
    expect(row).toBeDefined()
    const selected = typeof row!.chart === 'string' ? JSON.parse(row!.chart) : row!.chart
    expect(Object.keys(selected as object).sort()).toEqual(
      [...NOAH_PATIENT_CHART_STORED_KEYS].sort(),
    )
    expect(JSON.stringify(selected)).not.toContain('NEVER-READ')
    const asText = readNoahPatientChartRow({ ...row!, chart: JSON.stringify(selected) })
    const asObject = readNoahPatientChartRow({ ...row!, chart: selected })
    expect(asText).toEqual(asObject)
    expect(asObject).toMatchObject({ kind: 'kept', omittedKeys: ['referral'] })

    const refusedDetail = await service.detail({ orgId: org.id, slug: refused.slug })
    expect(refusedDetail.ok).toBe(true)
    if (!refusedDetail.ok) return
    const refusedRecord = new Map(
      refusedDetail.body.record.map((field) => [field.field, field.value]),
    )
    expect(refusedRecord.get('FirstName')).toEqual({ kind: 'text', text: 'Test' })
    for (const field of ['PatientNo', 'Gender', 'Comment', 'PatientDate'] as const) {
      expect(refusedRecord.get(field)).toEqual({ kind: 'not_displayed', reason: 'chart_not_kept' })
    }
  })
})
