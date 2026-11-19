import { expect, it } from 'vitest'
import { generateSlug, requireNoahEsEhrSystem } from '@quiver/types'
import { AppDataSource } from '@api-src/db/data-source'
import { CdrIngestionRun } from '@api-src/entities/CdrIngestionRun'
import { CdrPatient } from '@api-src/entities/CdrPatient'
import { NoahEsActionLocator } from '@api-src/entities/NoahEsActionLocator'
import { Org } from '@api-src/entities/Org'
import { upsertCdrSourceCapture } from '@api-src/services/cdr/CdrCaptureUpsert'
import { NoahClinicalReviewService } from '@api-src/services/cdr/noahClinicalReviewService'
import { describeDb } from '../setup'

const GUID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'

function xml(bytes: number): string {
  return `<Note>${'a '.repeat((bytes - '<Note></Note>'.length) / 2)}</Note>`
}

function encoded(bytes: number): string {
  return Buffer.from(xml(bytes), 'utf8').toString('base64')
}

describeDb('review detail sizes actions in SQL before loading them', () => {
  it('stubs an over-cap action and an over-budget action from the stored size and keeps the rest', async () => {
    const noahEs = requireNoahEsEhrSystem().code
    const org = await AppDataSource.getRepository(Org).save(
      Object.assign(new Org(), {
        name: `Review size ${generateSlug()}`,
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
        sourceRef: 'review-size',
        startedAt: new Date(),
        status: 'running',
      }),
    )
    const patient = await AppDataSource.getRepository(CdrPatient).save(
      Object.assign(new CdrPatient(), {
        orgId: org.id,
        sourceCaptureId: (
          await upsertCdrSourceCapture(AppDataSource.manager, {
            orgId: org.id,
            ehrSystem: noahEs,
            ehrRecordKind: 'patient',
            ehrRecordId: GUID,
            payloadHash: '1'.repeat(64),
            hashVersion: 1,
            rawPayload: { id: GUID },
            runId: run.id,
          })
        ).captureId,
        ehrSystem: noahEs,
        ehrId: GUID,
        noahPatientGuid: GUID,
        givenName: 'Test',
        familyName: 'Patient',
        dateOfBirth: '1980-01-01',
        phone: null,
        deactivatedAt: null,
      }),
    )

    // A 2 MiB action, five of 900 KB against the 4 MiB budget, then a small one
    // and an over-cap one written with the capitalised key spellings.
    const specs = [
      { id: 'act-0', bytes: 2 * 1024 * 1024, payload: 'camel' },
      ...[1, 2, 3, 4, 5].map((n) => ({ id: `act-${n}`, bytes: 900_000, payload: 'camel' })),
      { id: 'act-6', bytes: 2000, payload: 'pascal' },
      { id: 'act-7', bytes: 2 * 1024 * 1024, payload: 'pascal' },
    ]
    const slugs = new Map<string, string>()
    for (const [index, spec] of specs.entries()) {
      const body =
        spec.payload === 'camel'
          ? {
              actionId: spec.id,
              dataTypeCode: 256,
              description: 'Journal',
              data: { legacyData: { base64EncodedData: encoded(spec.bytes) } },
            }
          : {
              ActionId: spec.id,
              DataTypeCode: 256,
              Description: 'Journal entry',
              ActionDate: '2024-01-02T15:04:05',
              Data: { LegacyData: { Base64EncodedData: encoded(spec.bytes) } },
            }
      const written = await upsertCdrSourceCapture(AppDataSource.manager, {
        orgId: org.id,
        ehrSystem: noahEs,
        ehrRecordKind: 'patient_action',
        ehrRecordId: spec.id,
        payloadHash: String(index).repeat(64).slice(0, 64),
        hashVersion: 1,
        rawPayload: body,
        runId: run.id,
      })
      slugs.set(spec.id, written.slug ?? '')
      await AppDataSource.getRepository(NoahEsActionLocator).save(
        Object.assign(new NoahEsActionLocator(), {
          orgId: org.id,
          actionId: spec.id,
          patientId: patient.id,
          sessionId: null,
          dataType: 256,
          removedAt: null,
        }),
      )
    }
    const result = await new NoahClinicalReviewService(AppDataSource).detail({
      orgId: org.id,
      slug: patient.slug,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    const bySlug = new Map(
      result.body.sessions.flatMap((session) => session.actions).map((a) => [a.captureSlug, a]),
    )
    expect(bySlug.get(slugs.get('act-0')!)).toMatchObject({
      label: 'Journal',
      presentation: 'stub',
      parseRejections: [{ reason: 'over_display_cap' }],
    })
    for (const id of ['act-1', 'act-2', 'act-3', 'act-4']) {
      expect(bySlug.get(slugs.get(id)!)?.presentation).toBe('public')
    }
    expect(bySlug.get(slugs.get('act-5')!)).toMatchObject({
      presentation: 'stub',
      parseRejections: [{ reason: 'over_review_budget' }],
    })
    expect(bySlug.get(slugs.get('act-6')!)?.presentation).toBe('public')
    expect(bySlug.get(slugs.get('act-7')!)).toMatchObject({
      actionDate: '2024-01-02T15:04:05.000Z',
      presentation: 'stub',
      parseRejections: [{ reason: 'over_display_cap' }],
    })
  })
})
