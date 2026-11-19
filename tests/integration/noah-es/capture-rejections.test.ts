import { expect, it } from 'vitest'
import { generateSlug, requireNoahEsEhrSystem, type NoahParseRejection } from '@quiver/types'
import type { NoahClinicalAction } from '@api-src/cdr/adapters/suno/noahClinicalAction'
import { AppDataSource } from '@api-src/db/data-source'
import { CdrIngestionRun } from '@api-src/entities/CdrIngestionRun'
import { CdrPatient } from '@api-src/entities/CdrPatient'
import { CdrSourceCapture } from '@api-src/entities/CdrSourceCapture'
import { Org } from '@api-src/entities/Org'
import { upsertCdrSourceCapture } from '@api-src/services/cdr/CdrCaptureUpsert'
import {
  emptyNoahClinicalUpsertCounters,
  NOAH_CLINICAL_SCOPE_MEASURES_ONLY,
  upsertNoahClinicalAction,
} from '@api-src/services/cdr/noahClinicalUpsert'
import {
  NOAH_ES_KEPT_REJECTIONS_MAX,
  placeNoahEsCapture,
} from '@api-src/services/noahEs/noahEsCurrentCapture'
import { describeDb } from '../setup'

const ACTION = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const PATIENT = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'

async function makeOrg(): Promise<Org> {
  const org = new Org()
  org.name = `Capture rejections ${generateSlug()}`
  org.type = 2
  org.isHipaaCe = true
  org.deactivatedAt = null
  org.ehrSystem = 1
  org.ehrPracticeId = generateSlug()
  return AppDataSource.getRepository(Org).save(org)
}

async function makeRun(orgId: number): Promise<CdrIngestionRun> {
  const row = new CdrIngestionRun()
  row.orgId = orgId
  row.slug = generateSlug()
  row.ehrSystem = requireNoahEsEhrSystem().code
  row.importMechanism = 2
  row.sourceRef = 'capture-rejections'
  row.startedAt = new Date()
  row.status = 'running'
  return AppDataSource.getRepository(CdrIngestionRun).save(row)
}

function hash(seed: string): string {
  return seed.repeat(64).slice(0, 64)
}

function rejection(byteSize: number): NoahParseRejection {
  return { status: 'parse_rejected', reason: 'over_capture_total_cap', byteSize }
}

async function capturesFor(orgId: number, kind: string, recordId: string) {
  return AppDataSource.getRepository(CdrSourceCapture).find({
    where: { orgId, ehrRecordKind: kind, ehrRecordId: recordId },
    order: { id: 'ASC' },
  })
}

describeDb('rejections on stored captures, against MySQL', () => {
  it('keeps the prior payload current, records the refusal on it, and trims to the last five', async () => {
    const org = await makeOrg()
    const run = await makeRun(org.id)
    const noahEs = requireNoahEsEhrSystem().code
    const base = {
      orgId: org.id,
      ehrSystem: noahEs,
      ehrRecordKind: 'patient_action',
      ehrRecordId: ACTION,
      hashVersion: 1,
      runId: run.id,
    }
    const first = await AppDataSource.transaction((manager) =>
      placeNoahEsCapture(manager, {
        ...base,
        refused: false,
        payloadHash: hash('1'),
        rawPayload: { actionId: ACTION, marker: 'kept-bytes' },
      }),
    )
    expect(first.keptPriorPayload).toBe(false)

    const refusedHashes = ['2', '3', '4', '5', '6', '7', 'a']
    for (const [index, seed] of refusedHashes.entries()) {
      const placed = await AppDataSource.transaction((manager) =>
        placeNoahEsCapture(manager, {
          ...base,
          refused: true,
          payloadHash: hash(seed),
          rawPayload: null,
          parseRejections: [rejection(1000 + index)],
        }),
      )
      expect(placed.keptPriorPayload).toBe(true)
      expect(placed.captureId).toBe(first.captureId)
      expect(placed.wasNew).toBe(true)
    }

    const rows = await capturesFor(org.id, 'patient_action', ACTION)
    const current = rows.filter((row) => row.supersededAt == null)
    expect(current).toHaveLength(1)
    expect(current[0]?.id).toBe(first.captureId)
    expect(current[0]?.rawPayload).toEqual({ actionId: ACTION, marker: 'kept-bytes' })
    expect(current[0]?.parseRejectionsJson).toHaveLength(NOAH_ES_KEPT_REJECTIONS_MAX)
    expect(current[0]?.parseRejectionsJson?.map((row) => row.byteSize)).toEqual([
      1002, 1003, 1004, 1005, 1006,
    ])
    const refused = rows.filter((row) => row.id !== first.captureId)
    expect(refused).toHaveLength(refusedHashes.length)
    for (const row of refused) {
      expect(row.rawPayload).toBeNull()
      expect(row.supersededAt).not.toBeNull()
    }

    const repeat = await AppDataSource.transaction((manager) =>
      placeNoahEsCapture(manager, {
        ...base,
        refused: true,
        payloadHash: hash('a'),
        rawPayload: null,
        parseRejections: [rejection(1006)],
      }),
    )
    expect(repeat.wasNew).toBe(false)
    expect(await capturesFor(org.id, 'patient_action', ACTION)).toHaveLength(rows.length)
  })

  it('writes an unprojected stub keyed on the payload hash and retires it on a clean decode', async () => {
    const org = await makeOrg()
    const run = await makeRun(org.id)
    const seed = await upsertCdrSourceCapture(AppDataSource.manager, {
      orgId: org.id,
      ehrSystem: 1,
      ehrRecordKind: 'patient',
      ehrRecordId: 'suno-patient-1',
      payloadHash: hash('9'),
      hashVersion: 1,
      rawPayload: { id: 'suno-patient-1' },
      runId: run.id,
    })
    const patient = await AppDataSource.getRepository(CdrPatient).save(
      Object.assign(new CdrPatient(), {
        orgId: org.id,
        sourceCaptureId: seed.captureId,
        ehrSystem: 1,
        ehrId: 'suno-patient-1',
        givenName: 'Test',
        familyName: 'Patient',
        dateOfBirth: '1980-01-01',
        phone: null,
        deactivatedAt: null,
      }),
    )
    const action = (
      normalized: unknown,
      rejections: NoahClinicalAction['rejections'],
    ): NoahClinicalAction => ({
      source: 'noah_kb_export',
      canonicalEhrId: ACTION,
      dataType: 1,
      typeOfData: 'Audiogram',
      actionDescription: 'Pure tone audiometry',
      actionDate: new Date('2024-01-02T15:04:05.000Z'),
      sessionDate: null,
      noahPatientGuid: PATIENT,
      sunoRowId: null,
      actionId: null,
      normalized: normalized as NoahClinicalAction['normalized'],
      sourceUsed: 'noah_kb_export',
      rejections,
      captureFields: {
        id: null,
        action_id: null,
        action_date: '2024-01-02T15:04:05.000Z',
        data_type: 1,
        data_type_display: 'Audiogram',
        session_id: null,
        patient_id: PATIENT,
      },
    })
    const rejected = (sha: string, size: number): NoahClinicalAction['rejections'] => [
      { ...rejection(size), reason: 'base64_over_cap', payloadSha256: hash(sha) },
    ]
    const counters = emptyNoahClinicalUpsertCounters()
    const run1 = async (clinical: NoahClinicalAction) =>
      upsertNoahClinicalAction({
        dataSource: AppDataSource,
        org,
        run,
        patient,
        clinical,
        scope: NOAH_CLINICAL_SCOPE_MEASURES_ONLY,
        visits: [],
        devicesForMeasures: [],
        counters,
        auditSource: 'noah_kb_export',
      })

    await run1(action(null, rejected('a', 5000)))
    await run1(action(null, rejected('a', 5000)))
    await run1(action(null, rejected('b', 6000)))

    const stubs = await capturesFor(org.id, 'patient_measure', ACTION)
    expect(stubs).toHaveLength(2)
    expect(stubs.map((row) => row.parseRejectionsJson?.[0]?.byteSize)).toEqual([5000, 6000])
    expect(stubs[0]?.seenCount).toBe(2)
    expect(stubs.every((row) => row.supersededAt == null)).toBe(true)
    expect(counters.parseRejected.base64_over_cap).toBe(2)

    await run1(
      action(
        {
          HIMSAAudiometricStandard: {
            ToneThresholdAudiogram: [
              {
                EarSide: 'Right',
                TonePoints: [{ StimulusFrequency: '1000', StimulusLevel: '40' }],
              },
            ],
          },
        },
        undefined,
      ),
    )

    const after = await capturesFor(org.id, 'patient_measure', ACTION)
    const retired = after.filter((row) => row.supersededAt != null)
    expect(retired.map((row) => row.id).sort()).toEqual(stubs.map((row) => row.id).sort())
    for (const row of retired) {
      expect(row.rawPayload).toBeNull()
      expect(row.parseRejectionsJson).toBeNull()
    }
    const live = after.filter((row) => row.supersededAt == null)
    expect(live).toHaveLength(1)
    for (const row of live) {
      expect(row.rawPayload).not.toBeNull()
    }
  })
})
