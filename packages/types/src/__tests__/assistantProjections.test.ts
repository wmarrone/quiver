import { describe, expect, it } from 'vitest'
import {
  ASSISTANT_PROJECTION_MAPPERS,
  PLATFORM_FINDING_CATALOG,
  PLATFORM_FINDING_CODES,
  applyFeatureDefaultPatches,
  matrixToDefaultsPayload,
  defaultsPayloadToMatrix,
  projectAuthDomain,
  projectFeatureHolders,
  projectOperatorOrgStatus,
  projectOrgDetail,
  projectOrgRelationship,
  projectSecurityEventsList,
  projectUserAccess,
  projectUserLocationOptions,
} from '../index.js'

const UNSAFE_MARKERS = [
  'PATIENT_PHI_SECRET_NAME',
  'PAT-99999',
  'raw_driver_sql_error_leak',
  'bearer_token_preview_abc123',
  's3://bucket/phi/key.csv',
  'noah_tenant_id_secret',
  'oidc_client_secret_ciphertext_leak',
  'secret_metadata_value',
]

function expectNoUnsafeStrings(value: unknown, label: string): void {
  const serialized = JSON.stringify(value)
  for (const marker of UNSAFE_MARKERS) {
    expect(serialized, `${label} leaked ${marker}`).not.toContain(marker)
  }
}

describe('assistant projection mappers (R3, R5-R8)', () => {
  it('redacts unsafe fields from org, relationship, auth domain, location options, org status, and security events', () => {
    const unsafeBag = {
      id: 987654,
      patientId: 'PAT-99999',
      patientName: 'PATIENT_PHI_SECRET_NAME',
      lastError: 'raw_driver_sql_error_leak',
      tokenPreview: 'bearer_token_preview_abc123',
      s3Key: 's3://bucket/phi/key.csv',
      tenantId: 'noah_tenant_id_secret',
      oidcClientSecretCiphertext: 'oidc_client_secret_ciphertext_leak',
      metadata: { note: 'secret_metadata_value' },
      providerConfig: { client_secret: 'oidc_client_secret_ciphertext_leak' },
    }

    const org = projectOrgDetail({
      ...unsafeBag,
      slug: 'orgabc1',
      name: 'Acme Hearing',
      type: 1,
      isPracticeGroup: false,
      isHipaaCe: true,
      deactivatedAt: null,
      ehrSystem: 'suno',
      ehrPracticeId: '101',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    })
    expectNoUnsafeStrings(org, 'projectOrgDetail')
    expect('id' in org).toBe(false)
    expect('metadata' in org).toBe(false)

    const rel = projectOrgRelationship({
      ...unsafeBag,
      slug: 'relabc1',
      sourceOrgId: 10,
      targetOrgId: 20,
      sourceOrgSlug: 'src1',
      targetOrgSlug: 'tgt1',
      context: 2,
      isHipaaBa: true,
      deactivatedAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    })
    expectNoUnsafeStrings(rel, 'projectOrgRelationship')
    expect('sourceOrgId' in rel).toBe(false)
    expect('targetOrgId' in rel).toBe(false)

    const locOpts = projectUserLocationOptions([
      { ...unsafeBag, slug: 'loc1', name: 'Main Clinic', deactivatedAt: null },
    ])
    expectNoUnsafeStrings(locOpts, 'projectUserLocationOptions')
    expect(locOpts).toEqual([{ slug: 'loc1', name: 'Main Clinic', deactivatedAt: null }])

    const activeDomain = projectAuthDomain({
      ...unsafeBag,
      slug: 'dom1',
      domain: 'acme.example.com',
      providerType: 'oidc_generic',
      syncStatus: 'active',
      allowJitProvisioning: true,
      emailOtpLoginEnabled: false,
      verifiedAt: '2026-01-01T00:00:00.000Z',
      owningOrgSlug: 'orgabc1',
      verificationToken: 'should-not-appear-when-active',
    })
    expectNoUnsafeStrings(activeDomain, 'projectAuthDomain(active)')
    expect(activeDomain.dnsVerificationRecord).toBeUndefined()

    const unverifiedDomain = projectAuthDomain({
      ...unsafeBag,
      slug: 'dom2',
      domain: 'acme2.example.com',
      providerType: 'cognito_native',
      syncStatus: 'unverified',
      allowJitProvisioning: false,
      emailOtpLoginEnabled: true,
      verifiedAt: null,
      owningOrgSlug: 'orgabc1',
      verificationToken: 'quiver-verify-token',
    })
    expectNoUnsafeStrings(unverifiedDomain, 'projectAuthDomain(unverified)')
    expect(unverifiedDomain.dnsVerificationRecord).toEqual({
      type: 'TXT',
      name: '_quiver-verify.acme2.example.com',
      value: 'quiver-verify-token',
    })

    const secList = projectSecurityEventsList({
      items: [
        {
          cursor: '123',
          action: 'LOGIN_FAILURE',
          reasonCode: 'bad_password',
          actorUserSlug: 'usr1',
          actorOrgSlug: 'org1',
          effectiveOrgSlug: 'org1',
          via: 'web',
          assistantGrantSlug: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          ...(unsafeBag as Record<string, unknown>),
        } as unknown as Parameters<typeof projectSecurityEventsList>[0]['items'][number],
      ],
      nextCursor: null,
    })
    expectNoUnsafeStrings(secList, 'projectSecurityEventsList')

    const orgStatus = projectOperatorOrgStatus({
      checkedAt: '2026-01-01T00:00:00.000Z',
      org: {
        slug: 'org1',
        name: 'Clinic',
        type: 1,
        isPracticeGroup: false,
        isHipaaCe: true,
        active: true,
        deactivatedAt: null,
      },
      ehr: {
        configured: true,
        ehrSystem: 'suno',
        tokenConfigured: true,
        tokenRotatedAt: null,
        autoSyncEnabled: true,
        pendingFileImportEnabled: false,
        pendingFullResync: false,
        lastTestStatus: 'ok',
        lastTestAt: null,
        hasTestError: false,
        lastSyncStatus: 'ok',
        lastSyncAt: null,
        hasSyncError: false,
        cursors: {
          patientsUpdatedAt: null,
          visitsUpdatedAt: null,
          invoicesUpdatedAt: null,
          paymentsUpdatedAt: null,
          appointmentsUpdatedAt: null,
        },
        recentRuns: [],
        ...(unsafeBag as Record<string, unknown>),
      } as unknown as Parameters<typeof projectOperatorOrgStatus>[0]['ehr'],
      inboundFilesLast7d: [],
      noahEs: {
        configured: true,
        status: 'connected',
        eventSubscriptionState: 'active',
        lastFailureCode: null,
        pendingEventCount: 0,
        oldestPendingEventAt: null,
        lastSyncAt: null,
        ...(unsafeBag as Record<string, unknown>),
      } as unknown as Parameters<typeof projectOperatorOrgStatus>[0]['noahEs'],
      authDomains: [],
      backgroundWork: {
        pendingCount: 0,
        runningCount: 0,
        failedLast24hCount: 0,
        oldestPendingAt: null,
      },
      financialFreshness: { latestSyncAt: null, stale: false },
      users: { activeCount: 1, invitedCount: 0, deactivatedCount: 0, activeAdminCount: 1 },
      featureGrantsByRole: {},
      findings: [],
    })
    expectNoUnsafeStrings(orgStatus, 'projectOperatorOrgStatus')
  })

  it('defines catalog templates and admin paths for all 26 R5 finding codes', () => {
    expect(PLATFORM_FINDING_CODES).toHaveLength(26)
    for (const code of PLATFORM_FINDING_CODES) {
      const entry = PLATFORM_FINDING_CATALOG[code]
      expect(entry.code).toBe(code)
      const summary = entry.buildSummary({
        count: 3,
        orgSlug: 'org1',
        subjectSlug: 'sub1',
        minutes: 45,
        hours: 5,
        days: 10,
      })
      expect(summary.length).toBeGreaterThan(5)
      const adminPath = entry.buildAdminPath({ orgSlug: 'org1', subjectSlug: 'sub1' })
      expect(adminPath.startsWith('/admin/')).toBe(true)
    }
  })

  it('exports a non-empty registry of projection mappers', () => {
    expect(Object.keys(ASSISTANT_PROJECTION_MAPPERS).length).toBeGreaterThanOrEqual(40)
  })

  it('preserves both regular Network and practice-group defaults when patching a single cell (AC18)', () => {
    const empty = matrixToDefaultsPayload(defaultsPayloadToMatrix({ featureDefaults: [] }))
    const updated = applyFeatureDefaultPatches(empty, [
      { orgType: 1, roleKey: 'org_admin', featureKey: 'org-admin.users.manage', enabled: true },
      {
        orgType: 1,
        roleKey: 'practice_manager',
        featureKey: 'org-admin.users.manage',
        enabled: true,
      },
    ])
    const networkAdmin = updated.featureDefaults.find(
      (r) =>
        r.orgType === 1 && r.roleKey === 'org_admin' && r.featureKey === 'org-admin.users.manage',
    )
    const groupManager = updated.featureDefaults.find(
      (r) =>
        r.orgType === 1 &&
        r.roleKey === 'practice_manager' &&
        r.featureKey === 'org-admin.users.manage',
    )
    expect(networkAdmin?.enabled).toBe(true)
    expect(groupManager?.enabled).toBe(true)
  })

  it('projects QVR-176 user access hats and feature holders with practice scopes', () => {
    const access = projectUserAccess({
      userSlug: 'user1',
      displayName: 'Jane Admin',
      email: 'jane@example.com',
      hats: [
        {
          org: { slug: 'net1', name: 'Acme Net', type: 1, isPracticeGroup: false },
          isHomeOrg: true,
          roleLabel: 'Network Admin',
          features: [
            {
              featureKey: 'operational.facilities.manage',
              granted: true,
              plainReason: 'Assigned',
              assignment: {
                slug: 'asgn1',
                allPractices: false,
                practices: [
                  { slug: 'pracA', name: 'Practice A' },
                  { slug: 'pracB', name: 'Practice B' },
                ],
              },
            },
            {
              featureKey: 'operational.equipment.manage',
              granted: false,
              reason: 'not-assigned',
              plainReason: 'Not assigned',
            },
          ],
        },
      ],
    })
    expect(access.homeOrgSlug).toBe('net1')
    expect(access.orgs).toHaveLength(1)
    expect(access.orgs[0]?.features).toEqual([
      {
        featureKey: 'operational.facilities.manage',
        granted: true,
        status: 'granted',
        reason: '',
        plainReason: 'Assigned',
        allPractices: false,
        practiceSlugs: ['pracA', 'pracB'],
        assignmentSlug: 'asgn1',
      },
      {
        featureKey: 'operational.equipment.manage',
        granted: false,
        status: 'denied',
        reason: 'not-assigned',
        plainReason: 'Not assigned',
      },
    ])

    const holders = projectFeatureHolders({
      orgSlug: 'net1',
      featureKey: 'operational.facilities.manage',
      holders: [
        {
          userSlug: 'user1',
          displayName: 'Jane Admin',
          email: 'jane@example.com',
          roleLabel: 'Network Admin',
          source: 'assignment',
          allPractices: false,
          practices: [{ slug: 'pracA', name: 'Practice A' }],
          assignmentSlug: 'asgn1',
        },
      ],
    })
    expect(holders.holders[0]).toMatchObject({
      userSlug: 'user1',
      source: 'assignment',
      allPractices: false,
      practiceSlugs: ['pracA'],
      assignmentSlug: 'asgn1',
    })
  })
})
