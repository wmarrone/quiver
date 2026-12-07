import request from 'supertest'
import { expect, it, vi } from 'vitest'
import { generateSlug, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { CDR_AUDIT_ACTIONS } from '../../../apps/api/src/audit/cdrAuditActions'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { isNeverAgentPath } from '../../../apps/api/src/mcp/assistantBearerWriteRoutes'
import { syncOrgIntakeSubmissions } from '../../../apps/api/src/services/cdr/intake/CdrIntakeImportService'
import { buildCdrIntakeTestApp } from '../../../apps/api/src/__tests__/support/cdrIntakeTestApp'
import { testPrincipal } from '../../../apps/api/src/__tests__/testPrincipal'
import { seedUser } from '../seed'
import { describeDb } from '../setup'
import {
  AUD_PRACTICE_TYPE,
  makeStaticIntakeClient,
  makeSyntheticSubmissionPayload,
  seedAssignmentWithMapping,
  seedCdrPatient,
  seedCdrVisit,
  seedIngestionRun,
  seedPracticeOrg,
  seedSourceCapture,
} from './intakeFixture'

const mockResolveEffectiveFeatures = vi.fn()
vi.mock('../../../apps/api/src/services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolveEffectiveFeatures(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

function grantFeatures(keys: string[]): void {
  mockResolveEffectiveFeatures.mockResolvedValue({
    features: keys,
    decisions: Object.fromEntries(keys.map((k) => [k, { granted: true, visible: true }])),
  })
}

describeDb('QVR-221 MySQL integration: authz, cross-org 404, unmatched org isolation, kill switch & fail-closed audit (AC8, BH221C-3, BH221C-4)', () => {
  it('enforces cross-org 404 on both intake reads, org isolation on unmatched queue, view-only writes, PHI/feature/kill-switch gates, and operator eligibility', async () => {
    const orgA = await seedPracticeOrg(AppDataSource, { name: 'Synthetic Authz Org A' })
    const orgB = await seedPracticeOrg(AppDataSource, { name: 'Synthetic Authz Org B' })
    const nonPracticeOrg = await seedPracticeOrg(AppDataSource, {
      name: 'Synthetic Platform NonPractice',
      type: PLATFORM_ORG_TYPE_CODE,
    })

    const runA = await seedIngestionRun(AppDataSource, orgA.id)
    const runB = await seedIngestionRun(AppDataSource, orgB.id)
    await seedAssignmentWithMapping(AppDataSource, orgA.id)
    await seedAssignmentWithMapping(AppDataSource, orgB.id)

    const capA = await seedSourceCapture(AppDataSource, orgA.id, runA.id)
    const capB = await seedSourceCapture(AppDataSource, orgB.id, runB.id)

    const patA = await seedCdrPatient(AppDataSource, {
      orgId: orgA.id,
      sourceCaptureId: capA.id,
      ehrId: 'pat-authz-a',
      givenName: 'AliceAuthz',
      familyName: 'SampleA',
    })
    const patB = await seedCdrPatient(AppDataSource, {
      orgId: orgB.id,
      sourceCaptureId: capB.id,
      ehrId: 'pat-authz-b',
      givenName: 'BobAuthz',
      familyName: 'SampleB',
    })
    const visitB = await seedCdrVisit(AppDataSource, {
      orgId: orgB.id,
      patientId: patB.id,
      sourceCaptureId: capB.id,
      ehrId: 'apt-authz-b',
      endedAt: new Date('2026-11-12T00:00:00.000Z'),
    })

    await syncOrgIntakeSubmissions({
      dataSource: AppDataSource,
      orgId: orgA.id,
      runId: runA.id,
      client: makeStaticIntakeClient([
        makeSyntheticSubmissionPayload({
          id: 'sub-authz-a-linked',
          patientId: patA.ehrId,
          submittedAt: '2026-11-10T10:00:00.000Z',
          firstName: 'AliceAuthz',
        }),
        makeSyntheticSubmissionPayload({
          id: 'sub-authz-a-unmatched',
          patientId: 'pat-missing-a',
          submittedAt: '2026-11-10T11:00:00.000Z',
          firstName: 'UnmatchedOrgA',
        }),
      ]),
      mode: 'full',
      nowFn: () => new Date('2026-11-10T12:00:00.000Z'),
    })

    await syncOrgIntakeSubmissions({
      dataSource: AppDataSource,
      orgId: orgB.id,
      runId: runB.id,
      client: makeStaticIntakeClient([
        makeSyntheticSubmissionPayload({
          id: 'sub-authz-b-linked',
          patientId: patB.ehrId,
          appointmentId: visitB.ehrId,
          submittedAt: '2026-11-10T10:00:00.000Z',
          firstName: 'BobAuthz',
        }),
        makeSyntheticSubmissionPayload({
          id: 'sub-authz-b-unmatched',
          patientId: 'pat-missing-b',
          submittedAt: '2026-11-10T11:00:00.000Z',
          firstName: 'UnmatchedOrgB',
        }),
      ]),
      mode: 'full',
      nowFn: () => new Date('2026-11-10T12:00:00.000Z'),
    })

    const staffUser = await seedUser(AppDataSource, {
      orgId: orgA.id,
      email: `staff-${generateSlug()}@example.test`,
    })
    const operatorUser = await seedUser(AppDataSource, {
      orgId: nonPracticeOrg.id,
      email: `operator-${generateSlug()}@example.test`,
      isAdmin: true,
    })

    let viewEnabled = true
    let failAudit = false
    let currentPrincipal = testPrincipal({
      userId: staffUser.id,
      homeUserId: staffUser.id,
      orgId: orgA.id,
      effectiveOrgId: orgA.id,
      homeOrgType: AUD_PRACTICE_TYPE,
      canAccessPhi: true,
    })

    const app = buildCdrIntakeTestApp({
      dataSource: AppDataSource,
      getPrincipal: () => currentPrincipal,
      isViewEnabled: () => viewEnabled,
      shouldFailAudit: () => failAudit,
    })

    grantFeatures(['cdr.clinical-review.read'])

    // 1) Org A reads its own patient -> 200 + real audit_log row written with zero PHI
    const ownRead = await request(app).get(`/api/cdr/patients/${patA.slug}/intake`)
    expect(ownRead.status).toBe(200)
    expect(ownRead.body.snapshots).toHaveLength(1)

    const auditRows = await AppDataSource.getRepository(AuditLog).find({
      where: {
        effectiveOrgId: orgA.id,
        action: CDR_AUDIT_ACTIONS.intakeSnapshot.read,
      },
      order: { id: 'DESC' },
      take: 1,
    })
    expect(auditRows).toHaveLength(1)
    expect(JSON.stringify(auditRows[0]!.details ?? {})).not.toContain('AliceAuthz')

    // 2) Cross-org 404 on BOTH intake reads (Org A asking for Org B patient & visit)
    const crossChart = await request(app).get(`/api/cdr/patients/${patB.slug}/intake`)
    expect(crossChart.status).toBe(404)

    const crossVisit = await request(app).get(
      `/api/cdr/patients/${patB.slug}/visits/${visitB.slug}/intake`,
    )
    expect(crossVisit.status).toBe(404)

    // 3) Org isolation on Unmatched queue: Org A sees ONLY Org A's unmatched row
    const unmatchedA = await request(app).get('/api/cdr/unmatched-intakes')
    expect(unmatchedA.status).toBe(200)
    expect(unmatchedA.body.total).toBe(1)
    expect(unmatchedA.body.items.map((i: { sunoSubmissionId: string }) => i.sunoSubmissionId)).toEqual(
      ['sub-authz-a-unmatched'],
    )
    expect(JSON.stringify(unmatchedA.body)).not.toContain('UnmatchedOrgB')

    // 4) Unmatched queue is strictly view-only: POST/DELETE -> 404
    expect((await request(app).post('/api/cdr/unmatched-intakes').send({})).status).toBe(404)
    expect((await request(app).delete('/api/cdr/unmatched-intakes/snap_1')).status).toBe(404)

    // 5) Kill switch OFF -> 404 on all 3 read routes
    viewEnabled = false
    expect((await request(app).get(`/api/cdr/patients/${patA.slug}/intake`)).status).toBe(404)
    expect((await request(app).get('/api/cdr/unmatched-intakes')).status).toBe(404)
    viewEnabled = true

    // 6) canAccessPhi=false -> 403, missing feature -> 403
    currentPrincipal = testPrincipal({
      userId: staffUser.id,
      homeUserId: staffUser.id,
      orgId: orgA.id,
      effectiveOrgId: orgA.id,
      homeOrgType: AUD_PRACTICE_TYPE,
      canAccessPhi: false,
    })
    expect((await request(app).get(`/api/cdr/patients/${patA.slug}/intake`)).status).toBe(403)
    expect((await request(app).get('/api/cdr/unmatched-intakes')).status).toBe(403)

    currentPrincipal = testPrincipal({
      userId: staffUser.id,
      homeUserId: staffUser.id,
      orgId: orgA.id,
      effectiveOrgId: orgA.id,
      homeOrgType: AUD_PRACTICE_TYPE,
      canAccessPhi: true,
    })
    grantFeatures([])
    expect((await request(app).get(`/api/cdr/patients/${patA.slug}/intake`)).status).toBe(403)
    grantFeatures(['cdr.clinical-review.read'])

    // 7) Fail-closed 500 when audit fails
    failAudit = true
    const auditDown = await request(app).get(`/api/cdr/patients/${patA.slug}/intake`)
    expect(auditDown.status).toBe(500)
    expect(auditDown.headers['content-type']).toContain('application/problem+json')
    failAudit = false

    // 8) Operator assignment routes: non-operator -> 403, operator on ineligible org -> 422 (BH221C-3), never-agent list
    expect((await request(app).get(`/api/orgs/${orgA.slug}/intake-assignment`)).status).toBe(403)
    expect(isNeverAgentPath(`/api/orgs/${orgA.slug}/intake-assignment`)).toBe(true)

    currentPrincipal = testPrincipal({
      userId: operatorUser.id,
      homeUserId: operatorUser.id,
      orgId: nonPracticeOrg.id,
      effectiveOrgId: nonPracticeOrg.id,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      isAdmin: true,
      homeIsAdmin: true,
    })
    const ineligibleRes = await request(app).get(
      `/api/orgs/${nonPracticeOrg.slug}/intake-assignment`,
    )
    expect(ineligibleRes.status).toBe(422)
    expect(ineligibleRes.body.type).toBe('/problems/cdr-org-not-eligible')

    const eligibleRes = await request(app).get(`/api/orgs/${orgA.slug}/intake-assignment`)
    expect(eligibleRes.status).toBe(200)
    expect(eligibleRes.body.status).toBe('active')
  })
})
