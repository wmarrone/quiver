import { expect, it } from 'vitest'
import { generateSlug, ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '@api-src/db/data-source'
import { AuditLog } from '@api-src/entities/AuditLog'
import { CdrIngestionRun } from '@api-src/entities/CdrIngestionRun'
import { CdrPatient } from '@api-src/entities/CdrPatient'
import { CdrSourceCapture } from '@api-src/entities/CdrSourceCapture'
import { MarketingGuestOtpAttempt } from '@api-src/entities/MarketingGuestOtpAttempt'
import { MarketingSupportList } from '@api-src/entities/MarketingSupportList'
import { MarketingSupportListDelivery } from '@api-src/entities/MarketingSupportListDelivery'
import { MarketingSupportListDownloadGrant } from '@api-src/entities/MarketingSupportListDownloadGrant'
import { MarketingSupportListGuestDownload } from '@api-src/entities/MarketingSupportListGuestDownload'
import { MarketingSupportListGuestDownloadRun } from '@api-src/entities/MarketingSupportListGuestDownloadRun'
import { MarketingSupportListMembership } from '@api-src/entities/MarketingSupportListMembership'
import { MarketingSupportListRun } from '@api-src/entities/MarketingSupportListRun'
import { Org } from '@api-src/entities/Org'
import { OrgFeatureGrant } from '@api-src/entities/OrgFeatureGrant'
import { backfillMarketingMembershipFirstAddedRun } from '@api-src/migrations/1745645100128-MarketingMembershipFirstAddedRunBackfill'
import { downloadMarketingGuestCsv } from '@api-src/services/marketing/marketingGuestDownload'
import { readMarketingGuestRuns } from '@api-src/services/marketing/marketingGuestRuns'
import { purgeMarketingGuestRetention } from '@api-src/services/marketing/marketingGuestRetention'
import { describeDb } from '../setup'

const DAY = 24 * 60 * 60 * 1000
const NOW = new Date('2026-11-11T15:00:00.000Z')
const EMAIL = 'ada.qvr155@example.com'

describeDb('QVR-155 guest run picker on MySQL', () => {
  it('QVR-155-AC10 AC11 and AC16 keep first-added, block run deletes, and purge children only', async () => {
    const org = await makeOrg()
    await enableMarketing(org.id)
    const list = await makeList(org.id)
    const patient = await makePatient(org.id)
    const clock = new Date('2026-10-01T12:00:00.000Z')
    const only = await makeRun(org.id, list.id, clock)
    const tiedA = await makeRun(org.id, list.id, new Date('2026-10-02T12:00:00.000Z'))
    const tiedB = await makeRun(org.id, list.id, new Date('2026-10-02T12:00:00.000Z'))
    const other = await makeRun(org.id, list.id, new Date('2026-10-03T12:00:00.000Z'))
    const free = await makeRun(org.id, list.id, new Date('2026-10-04T12:00:00.000Z'))
    const matched = await makeMember(org.id, list.id, patient.id, clock, null)
    const unmatched = await makeMember(
      org.id,
      list.id,
      patient.id,
      new Date('2026-09-01T00:00:00.000Z'),
      null,
      'device:unmatched',
    )
    const tied = await makeMember(
      org.id,
      list.id,
      patient.id,
      tiedA.evaluationAt,
      null,
      'device:tied',
    )
    const preset = await makeMember(
      org.id,
      list.id,
      patient.id,
      other.evaluationAt,
      only.id,
      'device:preset',
    )

    await runBackfill()
    await runBackfill()

    const members = AppDataSource.getRepository(MarketingSupportListMembership)
    expect((await members.findOneByOrFail({ id: matched.id })).firstAddedRunId).toBe(only.id)
    expect((await members.findOneByOrFail({ id: unmatched.id })).firstAddedRunId).toBeNull()
    expect((await members.findOneByOrFail({ id: tied.id })).firstAddedRunId).toBeNull()
    expect((await members.findOneByOrFail({ id: preset.id })).firstAddedRunId).toBe(only.id)

    const reloaded = await members.findOneByOrFail({ id: matched.id })
    reloaded.firstAddedRunId = null
    await members.save(reloaded)
    expect((await members.findOneByOrFail({ id: matched.id })).firstAddedRunId).toBe(only.id)

    const meta = AppDataSource.getMetadata(MarketingSupportListMembership)
    const joined = meta.relations.filter((relation) =>
      relation.joinColumns.some((column) => column.databaseName === 'first_added_run_id'),
    )
    expect(joined).toHaveLength(0)
    expect(meta.findColumnWithPropertyName('firstAddedRunId')?.isUpdate).toBe(false)

    const grant = await makeGrant(
      org.id,
      list.id,
      [matched.slug],
      new Date(NOW.getTime() + DAY),
      'download.qvr155@example.com',
    )
    await downloadMarketingGuestCsv(AppDataSource, grant.id, NOW, {
      sessionGrantSlug: grant.slug,
      buildAuditRow: (facts) => ({
        actorUserId: null,
        actorOrgId: facts.orgId,
        effectiveOrgId: facts.orgId,
        actingAsUserId: null,
        actorGrantId: null,
        action: 'marketing_support_list.download',
        resourceType: 'marketing_support_list_download',
        resourceId: facts.grantId,
        details: {
          grantSlug: facts.grantSlug,
          maskedEmail: facts.maskedEmail,
          mode: facts.mode,
          runSlugs: facts.runSlugs,
          includesEarlierItems: facts.includesEarlierItems,
          rowCount: facts.rowCount,
        },
        userAgent: null,
        requestPath: '/guest/marketing/csv',
        requestMethod: 'GET',
        ipAddress: '203.0.113.10',
      }),
    })
    expect((await members.findOneByOrFail({ id: matched.id })).firstAddedRunId).toBe(only.id)

    await expect(
      AppDataSource.query('DELETE FROM marketing_support_list_run WHERE id = ?', [only.id]),
    ).rejects.toThrow()
    const historyRun = tiedB
    const historyGrant = await makeGrant(
      org.id,
      list.id,
      [tied.slug],
      new Date(NOW.getTime() - 91 * DAY),
      EMAIL,
    )
    const download = await AppDataSource.getRepository(MarketingSupportListGuestDownload).save(
      AppDataSource.getRepository(MarketingSupportListGuestDownload).create({
        orgId: org.id,
        listId: list.id,
        grantId: historyGrant.id,
        downloadedAt: new Date(NOW.getTime() - 91 * DAY),
        mode: 'runs',
        includesEarlierItems: false,
        rowCount: 0,
      }),
    )
    await AppDataSource.getRepository(MarketingSupportListGuestDownloadRun).save(
      AppDataSource.getRepository(MarketingSupportListGuestDownloadRun).create({
        downloadId: download.id,
        runId: historyRun.id,
      }),
    )
    await expect(
      AppDataSource.query('DELETE FROM marketing_support_list_run WHERE id = ?', [historyRun.id]),
    ).rejects.toThrow()
    await AppDataSource.query('DELETE FROM marketing_support_list_run WHERE id = ?', [free.id])
    expect(
      await AppDataSource.getRepository(MarketingSupportListRun).findOneBy({ id: free.id }),
    ).toBeNull()

    const kept = await makeGrant(
      org.id,
      list.id,
      [unmatched.slug],
      new Date(NOW.getTime() - 89 * DAY),
      'kept.qvr155@example.com',
    )
    const keptDownload = await AppDataSource.getRepository(MarketingSupportListGuestDownload).save(
      AppDataSource.getRepository(MarketingSupportListGuestDownload).create({
        orgId: org.id,
        listId: list.id,
        grantId: kept.id,
        downloadedAt: new Date(NOW.getTime() - 89 * DAY),
        mode: 'full',
        includesEarlierItems: true,
        rowCount: 1,
      }),
    )
    await AppDataSource.getRepository(MarketingSupportListGuestDownloadRun).save(
      AppDataSource.getRepository(MarketingSupportListGuestDownloadRun).create({
        downloadId: keptDownload.id,
        runId: other.id,
      }),
    )
    await AppDataSource.getRepository(MarketingGuestOtpAttempt).save(
      AppDataSource.getRepository(MarketingGuestOtpAttempt).create({
        id: generateSlug().padEnd(36, 'a').slice(0, 36),
        grantId: kept.id,
        secretHash: 'b'.repeat(64),
        expiresAt: NOW,
      }),
    )
    await AppDataSource.getRepository(MarketingGuestOtpAttempt).save(
      AppDataSource.getRepository(MarketingGuestOtpAttempt).create({
        id: generateSlug().padEnd(36, 'c').slice(0, 36),
        grantId: historyGrant.id,
        secretHash: 'd'.repeat(64),
        expiresAt: NOW,
      }),
    )
    const delivery = await AppDataSource.getRepository(MarketingSupportListDelivery).save(
      AppDataSource.getRepository(MarketingSupportListDelivery).create({
        orgId: org.id,
        listId: list.id,
        kind: 'otp',
        status: 'completed',
        rowCount: 1,
        errorCode: null,
      }),
    )
    const auditBefore = await AppDataSource.getRepository(AuditLog).count({
      where: { actorOrgId: org.id },
    })
    await AppDataSource.getRepository(AuditLog).insert({
      actorUserId: null,
      actorOrgId: org.id,
      effectiveOrgId: org.id,
      actorGrantId: null,
      actingAsUserId: null,
      action: 'marketing_support_list.download',
      resourceType: 'marketing_support_list_download',
      resourceId: historyGrant.id,
      details: { grantSlug: historyGrant.slug, rowCount: 0 },
      userAgent: null,
      requestPath: '/guest/marketing/csv',
      requestMethod: 'GET',
      ipAddress: '203.0.113.10',
      createdAt: NOW,
    })

    await expect(
      AppDataSource.query('DELETE FROM marketing_support_list_download_grant WHERE id = ?', [
        historyGrant.id,
      ]),
    ).rejects.toThrow()
    const purged = await purgeMarketingGuestRetention(AppDataSource, NOW)
    expect(purged.perRunRows).toBeGreaterThan(0)
    expect(purged.downloadRows).toBeGreaterThan(0)
    expect(purged.codeAttempts).toBeGreaterThan(0)
    expect(
      await AppDataSource.getRepository(MarketingSupportListDownloadGrant).findOneBy({
        id: historyGrant.id,
      }),
    ).not.toBeNull()
    expect(
      await AppDataSource.getRepository(MarketingSupportListGuestDownload).findOneBy({
        grantId: historyGrant.id,
      }),
    ).toBeNull()
    expect(
      await AppDataSource.getRepository(MarketingGuestOtpAttempt).findOneBy({
        grantId: historyGrant.id,
      }),
    ).toBeNull()
    expect(
      await AppDataSource.getRepository(MarketingSupportListGuestDownload).findOneBy({
        id: keptDownload.id,
      }),
    ).not.toBeNull()
    expect(
      await AppDataSource.getRepository(MarketingGuestOtpAttempt).findOneBy({ grantId: kept.id }),
    ).not.toBeNull()
    expect(
      await AppDataSource.getRepository(MarketingSupportListDownloadGrant).findOneBy({
        id: kept.id,
      }),
    ).not.toBeNull()
    expect(await members.findOneBy({ id: matched.id })).not.toBeNull()
    expect(
      await AppDataSource.getRepository(MarketingSupportListRun).findOneBy({ id: only.id }),
    ).not.toBeNull()
    expect(
      await AppDataSource.getRepository(MarketingSupportListDelivery).findOneBy({
        id: delivery.id,
      }),
    ).not.toBeNull()
    expect(
      await AppDataSource.getRepository(AuditLog).count({ where: { actorOrgId: org.id } }),
    ).toBe(auditBefore + 1)
    const second = await purgeMarketingGuestRetention(AppDataSource, NOW)
    expect(second).toEqual({ perRunRows: 0, downloadRows: 0, codeAttempts: 0 })

    const fresh = await makeGrant(
      org.id,
      list.id,
      [matched.slug],
      new Date(NOW.getTime() + DAY),
      EMAIL,
    )
    const body = await readMarketingGuestRuns(AppDataSource, fresh.id, fresh.slug, NOW)
    expect(body.lastDownloadedAt).toBeNull()
  })
})

async function runBackfill(): Promise<void> {
  const runner = AppDataSource.createQueryRunner()
  await runner.connect()
  try {
    await backfillMarketingMembershipFirstAddedRun(runner)
  } finally {
    await runner.release()
  }
}

async function makeOrg(): Promise<Org> {
  const org = new Org()
  org.name = `QVR-155 guest runs ${generateSlug()}`
  org.type = ORG_TYPE_BY_KEY.get('aud_practice')!.code
  org.isHipaaCe = true
  org.deactivatedAt = null
  return AppDataSource.getRepository(Org).save(org)
}

async function enableMarketing(orgId: number): Promise<void> {
  const repo = AppDataSource.getRepository(OrgFeatureGrant)
  const rows = await repo.find({ where: { orgId, featureKey: 'marketing.support_lists' } })
  if (rows.length === 0) {
    await repo.save(
      repo.create({
        orgId,
        roleKey: 'practice_admin',
        featureKey: 'marketing.support_lists',
        enabled: true,
      }),
    )
    return
  }
  for (const row of rows) {
    row.enabled = true
    await repo.save(row)
  }
}

async function makeList(orgId: number): Promise<MarketingSupportList> {
  const repo = AppDataSource.getRepository(MarketingSupportList)
  return repo.save(
    repo.create({
      orgId,
      name: 'QVR-155 list',
      status: 'active',
      streamDedupe: false,
      criteriaJson: { version: 1, all: [] },
      columnSelectionJson: ['patient.given_name'],
      deactivatedAt: null,
    }),
  )
}

async function makePatient(orgId: number): Promise<CdrPatient> {
  const runs = AppDataSource.getRepository(CdrIngestionRun)
  const run = await runs.save(
    runs.create({
      orgId,
      ehrSystem: null,
      importMechanism: 2,
      sourceRef: 'qvr-155',
      startedAt: NOW,
      status: 'succeeded',
    }),
  )
  const captures = AppDataSource.getRepository(CdrSourceCapture)
  const capture = await captures.save(
    captures.create({
      orgId,
      firstRunId: run.id,
      lastRunId: run.id,
      ehrSystem: null,
      ehrRecordKind: 'patient',
      ehrRecordId: generateSlug(),
      payloadHash: generateSlug().padEnd(64, '0').slice(0, 64),
      hashVersion: 1,
      rawPayload: { synthetic: true },
      firstSeenAt: NOW,
      lastSeenAt: NOW,
    }),
  )
  const patients = AppDataSource.getRepository(CdrPatient)
  return patients.save(
    patients.create({
      orgId,
      sourceCaptureId: capture.id,
      ehrSystem: null,
      givenName: 'Ada',
      familyName: 'Fixture',
      deactivatedAt: null,
    }),
  )
}

async function makeRun(
  orgId: number,
  listId: number,
  evaluationAt: Date,
): Promise<MarketingSupportListRun> {
  const repo = AppDataSource.getRepository(MarketingSupportListRun)
  return repo.save(
    repo.create({
      orgId,
      listId,
      startedAt: evaluationAt,
      finishedAt: evaluationAt,
      evaluationAt,
      matchCount: 1,
      newHitCount: 1,
      status: 'completed',
      errorCode: null,
    }),
  )
}

async function makeMember(
  orgId: number,
  listId: number,
  patientId: number,
  hitAt: Date,
  firstAddedRunId: number | null,
  triggerKey = 'device:1',
): Promise<MarketingSupportListMembership> {
  const repo = AppDataSource.getRepository(MarketingSupportListMembership)
  return repo.save(
    repo.create({
      orgId,
      listId,
      patientId,
      triggerKey,
      hitAt,
      firstAddedRunId,
      lastRunId: null,
      deactivatedAt: null,
    }),
  )
}

async function makeGrant(
  orgId: number,
  listId: number,
  memberSlugs: string[],
  expiresAt: Date,
  recipientEmail: string | null = 'other.qvr155@example.com',
): Promise<MarketingSupportListDownloadGrant> {
  const repo = AppDataSource.getRepository(MarketingSupportListDownloadGrant)
  return repo.save(
    repo.create({
      orgId,
      listId,
      recipientEmail,
      expiresAt,
      verifiedAt: null,
      downloadedAt: null,
      revokedAt: null,
      memberSlugsJson: memberSlugs,
      columnKeysJson: ['patient.given_name'],
      createdByUserId: null,
    }),
  )
}
