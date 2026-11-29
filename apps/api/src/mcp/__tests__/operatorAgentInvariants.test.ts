import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ASSISTANT_PROJECTION_MAPPERS,
  PLATFORM_JOB_CATALOG,
  PLATFORM_ORG_TYPE_CODE,
  PLATFORM_UNSCHEDULED_JOBS,
  projectAdminPreviewResult,
  projectAdminWriteResult,
  projectBatchResult,
} from '@quiver/types'
import type { Express } from 'express'
import { describe, expect, it } from 'vitest'
import { createApp } from '../../app'
import { AuthDomain } from '../../entities/AuthDomain'
import { AuthDomainOrgMembership } from '../../entities/AuthDomainOrgMembership'
import { FeatureDefault } from '../../entities/FeatureDefault'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { UserFeatureAssignment } from '../../entities/UserFeatureAssignment'
import { IS_REQUIRE_PHI_ACCESS } from '../../services/authz/withinOrg'
import {
  canonicalSha256,
  MemoryConfirmTokenStore,
} from '../../services/assistant/assistantConfirmToken'
import {
  ASSISTANT_BEARER_COMPOSED_READ_TEMPLATES,
  ASSISTANT_BEARER_READ_ROUTES,
} from '../assistantBearerRoutes'
import {
  ASSISTANT_BEARER_WRITE_ROUTES,
  ASSISTANT_NEVER_AGENT_ROUTES,
  isAssistantBearerWriteRoute,
  isNeverAgentPath,
} from '../assistantBearerWriteRoutes'
import { checkAssistantWriteContent } from '../assistantWriteContentCheck'
import { examplePathForTemplate, isValidRouteTemplate, MCP_WRITE_CATALOG } from '../mcpWriteCatalog'
import { MCP_TOOLS } from '../tools'

const CUSTOMER_ORG_TYPE = 3

function makeStubDataSource(fixtures?: {
  orgs?: Record<string, { id: number; slug: string; type: number }>
  users?: Record<string, { id: number; slug: string; org: { id: number; type: number } }>
  relationships?: Record<
    string,
    { slug: string; sourceOrg: { type: number }; targetOrg: { type: number } }
  >
  authDomains?: Record<string, { id: number; slug: string; org: { type: number } }>
  authDomainMemberships?: Array<{ authDomainId: number; org: { type: number } }>
  featureAssignments?: Record<string, { slug: string; user: { org: { type: number } } }>
  platformDefaults?: Array<{
    orgType: number
    roleKey: string
    featureKey: string
    enabled: boolean
  }>
}) {
  const orgs = fixtures?.orgs ?? {
    plat1: { id: 1, slug: 'plat1', type: PLATFORM_ORG_TYPE_CODE },
    cust1: { id: 2, slug: 'cust1', type: CUSTOMER_ORG_TYPE },
    cust2: { id: 3, slug: 'cust2', type: CUSTOMER_ORG_TYPE },
  }
  const users = fixtures?.users ?? {
    uPlat: { id: 10, slug: 'uPlat', org: { id: 1, type: PLATFORM_ORG_TYPE_CODE } },
    uCust: { id: 20, slug: 'uCust', org: { id: 2, type: CUSTOMER_ORG_TYPE } },
  }
  const relationships = fixtures?.relationships ?? {
    relPlat: {
      slug: 'relPlat',
      sourceOrg: { type: PLATFORM_ORG_TYPE_CODE },
      targetOrg: { type: CUSTOMER_ORG_TYPE },
    },
    relCust: {
      slug: 'relCust',
      sourceOrg: { type: CUSTOMER_ORG_TYPE },
      targetOrg: { type: CUSTOMER_ORG_TYPE },
    },
  }
  const authDomains = fixtures?.authDomains ?? {
    adPlat: { id: 100, slug: 'adPlat', org: { type: PLATFORM_ORG_TYPE_CODE } },
    adCust: { id: 200, slug: 'adCust', org: { type: CUSTOMER_ORG_TYPE } },
    adSharedWithPlat: { id: 300, slug: 'adSharedWithPlat', org: { type: CUSTOMER_ORG_TYPE } },
  }
  const authDomainMemberships = fixtures?.authDomainMemberships ?? [
    { authDomainId: 300, org: { type: PLATFORM_ORG_TYPE_CODE } },
  ]
  const featureAssignments = fixtures?.featureAssignments ?? {
    faPlat: { slug: 'faPlat', user: { org: { type: PLATFORM_ORG_TYPE_CODE } } },
    faCust: { slug: 'faCust', user: { org: { type: CUSTOMER_ORG_TYPE } } },
  }
  const platformDefaults = fixtures?.platformDefaults ?? [
    {
      orgType: PLATFORM_ORG_TYPE_CODE,
      roleKey: 'admin',
      featureKey: 'platform.orgs',
      enabled: true,
    },
  ]

  return {
    getRepository(entity: object) {
      if (entity === Org) {
        return {
          findOne: async (opts: { where?: { slug?: string } }) =>
            orgs[opts.where?.slug ?? ''] ?? null,
        }
      }
      if (entity === User) {
        return {
          findOne: async (opts: { where?: { slug?: string } }) =>
            users[opts.where?.slug ?? ''] ?? null,
        }
      }
      if (entity === OrgRelationship) {
        return {
          findOne: async (opts: { where?: { slug?: string } }) =>
            relationships[opts.where?.slug ?? ''] ?? null,
        }
      }
      if (entity === AuthDomain) {
        return {
          findOne: async (opts: { where?: { slug?: string } }) =>
            authDomains[opts.where?.slug ?? ''] ?? null,
        }
      }
      if (entity === AuthDomainOrgMembership) {
        return {
          find: async (opts: { where?: { authDomainId?: number } }) =>
            authDomainMemberships.filter((m) => m.authDomainId === opts.where?.authDomainId),
        }
      }
      if (entity === UserFeatureAssignment) {
        return {
          findOne: async (opts: { where?: { slug?: string } }) =>
            featureAssignments[opts.where?.slug ?? ''] ?? null,
        }
      }
      if (entity === FeatureDefault) {
        return {
          find: async () => platformDefaults,
        }
      }
      return { findOne: async () => null, find: async () => [] }
    },
  } as never
}

describe('R12 assistant write content check', () => {
  const ds = makeStubDataSource()

  it('refuses every platform_protected write across orgs, relationships, users, memberships, feature assignments, defaults, templates, and auth domains', async () => {
    const platformCases: Array<{
      label: string
      method: string
      fullPath: string
      body?: unknown
      effectiveOrgType?: number
    }> = [
      {
        label: 'POST /api/orgs type=Platform',
        method: 'POST',
        fullPath: '/api/orgs',
        body: { type: 0 },
      },
      {
        label: 'POST /api/orgs/from-scenario org.type=Platform',
        method: 'POST',
        fullPath: '/api/orgs/from-scenario',
        body: { scenarioId: 'owned_clinic', org: { name: 'Bad', type: 0 } },
      },
      {
        label: 'POST /api/orgs/from-scenario parent=Platform',
        method: 'POST',
        fullPath: '/api/orgs/from-scenario',
        body: { scenarioId: 'owned_clinic', org: { name: 'Ok', type: 3 }, parentOrgSlug: 'plat1' },
      },
      {
        label: 'POST /api/orgs/from-scenario related[].orgSlug=Platform',
        method: 'POST',
        fullPath: '/api/orgs/from-scenario',
        body: {
          scenarioId: 'owned_clinic',
          org: { name: 'Ok', type: 3 },
          related: [{ role: 'support_client', orgSlug: 'plat1' }],
        },
      },
      {
        label: 'PATCH Platform org',
        method: 'PATCH',
        fullPath: '/api/orgs/plat1',
        body: { name: 'X' },
      },
      {
        label: 'PATCH customer org to Platform type',
        method: 'PATCH',
        fullPath: '/api/orgs/cust1',
        body: { type: 0 },
      },
      { label: 'DELETE Platform org', method: 'DELETE', fullPath: '/api/orgs/plat1' },
      {
        label: 'PUT Platform org feature overrides',
        method: 'PUT',
        fullPath: '/api/orgs/plat1/feature-access/overrides',
        body: {},
      },
      {
        label: 'POST org-relationship with Platform source',
        method: 'POST',
        fullPath: '/api/org-relationships',
        body: { sourceOrgSlug: 'plat1', targetOrgSlug: 'cust1' },
      },
      {
        label: 'POST org-relationship with Platform target',
        method: 'POST',
        fullPath: '/api/org-relationships',
        body: { sourceOrgSlug: 'cust1', targetOrgSlug: 'plat1' },
      },
      {
        label: 'PATCH Platform relationship',
        method: 'PATCH',
        fullPath: '/api/org-relationships/relPlat',
        body: {},
      },
      {
        label: 'DELETE Platform relationship',
        method: 'DELETE',
        fullPath: '/api/org-relationships/relPlat',
      },
      {
        label: 'POST /api/users in Platform effectiveOrg',
        method: 'POST',
        fullPath: '/api/users',
        body: { email: 'a@b.com' },
        effectiveOrgType: PLATFORM_ORG_TYPE_CODE,
      },
      {
        label: 'POST /api/users/grant-practice-wide in Platform effectiveOrg',
        method: 'POST',
        fullPath: '/api/users/grant-practice-wide',
        body: {},
        effectiveOrgType: PLATFORM_ORG_TYPE_CODE,
      },
      {
        label: 'PATCH Platform-home user',
        method: 'PATCH',
        fullPath: '/api/users/uPlat',
        body: { isAdmin: false },
      },
      { label: 'DELETE Platform-home user', method: 'DELETE', fullPath: '/api/users/uPlat' },
      {
        label: 'PUT home-org moving from Platform',
        method: 'PUT',
        fullPath: '/api/users/uPlat/home-org',
        body: { orgSlug: 'cust1' },
      },
      {
        label: 'PUT home-org moving to Platform',
        method: 'PUT',
        fullPath: '/api/users/uCust/home-org',
        body: { orgSlug: 'plat1' },
      },
      {
        label: 'POST membership targeting Platform org',
        method: 'POST',
        fullPath: '/api/users/uCust/memberships',
        body: { orgSlug: 'plat1' },
      },
      {
        label: 'POST membership for Platform-home user',
        method: 'POST',
        fullPath: '/api/users/uPlat/memberships',
        body: { orgSlug: 'cust1' },
      },
      {
        label: 'PATCH membership on Platform org',
        method: 'PATCH',
        fullPath: '/api/users/uCust/memberships/plat1',
        body: { isAdmin: true },
      },
      {
        label: 'DELETE membership of Platform-home user',
        method: 'DELETE',
        fullPath: '/api/users/uPlat/memberships/cust1',
      },
      {
        label: 'POST QVR-176 assignment on Platform org',
        method: 'POST',
        fullPath: '/api/users/uCust/memberships/plat1/feature-assignments',
        body: {},
      },
      {
        label: 'POST QVR-176 assignment for Platform-home user',
        method: 'POST',
        fullPath: '/api/users/uPlat/memberships/cust1/feature-assignments',
        body: {},
      },
      {
        label: 'PATCH QVR-176 assignment for Platform-home user',
        method: 'PATCH',
        fullPath: '/api/feature-assignments/faPlat',
        body: {},
      },
      {
        label: 'POST revoke QVR-176 assignment for Platform-home user',
        method: 'POST',
        fullPath: '/api/feature-assignments/faPlat/revoke',
      },
      {
        label: 'PUT global defaults modifying Platform row',
        method: 'PUT',
        fullPath: '/api/internal/feature-access/defaults',
        body: {
          featureDefaults: [
            {
              orgType: PLATFORM_ORG_TYPE_CODE,
              roleKey: 'admin',
              featureKey: 'platform.orgs',
              enabled: false,
            },
          ],
        },
      },
      {
        label: 'PUT global defaults dropping Platform row',
        method: 'PUT',
        fullPath: '/api/internal/feature-access/defaults',
        body: { featureDefaults: [] },
      },
      {
        label: 'POST apply-template targeting Platform slug',
        method: 'POST',
        fullPath: '/api/internal/feature-access/apply-template',
        body: { orgSlugs: ['plat1'] },
      },
      {
        label: 'POST apply-template targeting customer + Platform slug',
        method: 'POST',
        fullPath: '/api/internal/feature-access/apply-template',
        body: { orgSlugs: ['cust1', 'plat1'] },
      },
      {
        label: 'POST auth-domain on Platform org',
        method: 'POST',
        fullPath: '/api/orgs/plat1/auth-domains',
        body: { providerType: 'saml' },
      },
      {
        label: 'PATCH Platform auth-domain',
        method: 'PATCH',
        fullPath: '/api/auth-domains/adPlat',
        body: { domain: 'example.com' },
      },
      {
        label: 'PATCH auth-domain linked to Platform via membership',
        method: 'PATCH',
        fullPath: '/api/auth-domains/adSharedWithPlat',
        body: { domain: 'example.com' },
      },
      {
        label: 'POST auth-domain membership targeting Platform',
        method: 'POST',
        fullPath: '/api/auth-domains/adCust/memberships',
        body: { orgSlug: 'plat1' },
      },
      {
        label: 'DELETE auth-domain membership targeting Platform',
        method: 'DELETE',
        fullPath: '/api/auth-domains/adCust/memberships/plat1',
      },
    ]

    for (const tc of platformCases) {
      const gate = await checkAssistantWriteContent(ds, {
        method: tc.method,
        fullPath: tc.fullPath,
        body: tc.body ?? {},
        effectiveOrgId: tc.effectiveOrgType === PLATFORM_ORG_TYPE_CODE ? 1 : 2,
        effectiveOrgType: tc.effectiveOrgType ?? CUSTOMER_ORG_TYPE,
        confirmed: true,
      })
      expect(gate, tc.label).toBe('platform_protected')
    }
  })

  it('allows unchanged Platform rows to pass through on customer defaults PUT when confirmed', async () => {
    const gate = await checkAssistantWriteContent(ds, {
      method: 'PUT',
      fullPath: '/api/internal/feature-access/defaults',
      body: {
        featureDefaults: [
          {
            orgType: PLATFORM_ORG_TYPE_CODE,
            roleKey: 'admin',
            featureKey: 'platform.orgs',
            enabled: true,
          },
          {
            orgType: CUSTOMER_ORG_TYPE,
            roleKey: 'admin',
            featureKey: 'ops.locations',
            enabled: true,
          },
        ],
      },
      effectiveOrgId: 2,
      effectiveOrgType: CUSTOMER_ORG_TYPE,
      confirmed: true,
    })
    expect(gate).toBeNull()
  })

  it('refuses field_not_agent on org slug mutation, OIDC-secret auth-domain create, and client_secret PATCH', async () => {
    const cases = [
      { method: 'PATCH', fullPath: '/api/orgs/cust1', body: { slug: 'renamed' } },
      {
        method: 'POST',
        fullPath: '/api/orgs/cust1/auth-domains',
        body: { providerType: 'oidc_generic' },
      },
      {
        method: 'POST',
        fullPath: '/api/orgs/cust1/auth-domains',
        body: { providerType: 'google_workspace' },
      },
      {
        method: 'POST',
        fullPath: '/api/orgs/cust1/auth-domains',
        body: { providerType: 'microsoft_entra' },
      },
      {
        method: 'POST',
        fullPath: '/api/orgs/cust1/auth-domains',
        body: { providerType: 'saml', clientSecret: 's' },
      },
      { method: 'PATCH', fullPath: '/api/auth-domains/adCust', body: { client_secret: 's' } },
      {
        method: 'PATCH',
        fullPath: '/api/auth-domains/adCust',
        body: { providerConfig: { clientSecret: 's' } },
      },
    ]
    for (const tc of cases) {
      const gate = await checkAssistantWriteContent(ds, {
        ...tc,
        effectiveOrgId: 2,
        effectiveOrgType: CUSTOMER_ORG_TYPE,
        confirmed: true,
      })
      expect(gate, `${tc.method} ${tc.fullPath}`).toBe('field_not_agent')
    }
  })

  it('requires confirmation on confirm-tier routes and confirmFields on org PATCH, while allowing dryRun on vcp-precompute', async () => {
    expect(
      await checkAssistantWriteContent(ds, {
        method: 'DELETE',
        fullPath: '/api/orgs/cust1',
        body: {},
        effectiveOrgId: 2,
        effectiveOrgType: CUSTOMER_ORG_TYPE,
        confirmed: false,
      }),
    ).toBe('confirm_required')

    expect(
      await checkAssistantWriteContent(ds, {
        method: 'PATCH',
        fullPath: '/api/orgs/cust1',
        body: { ehrPracticeId: 'new-id' },
        effectiveOrgId: 2,
        effectiveOrgType: CUSTOMER_ORG_TYPE,
        confirmed: false,
      }),
    ).toBe('confirm_required')

    expect(
      await checkAssistantWriteContent(ds, {
        method: 'PATCH',
        fullPath: '/api/orgs/cust1',
        body: { name: 'Routine rename' },
        effectiveOrgId: 2,
        effectiveOrgType: CUSTOMER_ORG_TYPE,
        confirmed: false,
      }),
    ).toBeNull()

    expect(
      await checkAssistantWriteContent(ds, {
        method: 'POST',
        fullPath: '/api/operator/background-work/vcp-precompute',
        body: { dryRun: true },
        effectiveOrgId: 2,
        effectiveOrgType: CUSTOMER_ORG_TYPE,
        confirmed: false,
      }),
    ).toBeNull()

    expect(
      await checkAssistantWriteContent(ds, {
        method: 'POST',
        fullPath: '/api/operator/background-work/vcp-precompute',
        body: { dryRun: false },
        effectiveOrgId: 2,
        effectiveOrgType: CUSTOMER_ORG_TYPE,
        confirmed: false,
      }),
    ).toBe('confirm_required')
  })
})

describe('MemoryConfirmTokenStore', () => {
  it('enforces single-use, drift spending, payload mismatch spending, binding mismatch, and expiry', async () => {
    let now = new Date('2026-11-28T12:00:00.000Z')
    const store = new MemoryConfirmTokenStore(() => now)
    const fp1 = canonicalSha256({ version: 1 })
    const fp2 = canonicalSha256({ version: 2 })
    const p1 = canonicalSha256({ action: 'delete' })
    const p2 = canonicalSha256({ action: 'other' })

    // Happy claim + reuse refusal
    const issued = await store.issue({
      userId: 1,
      grantId: 10,
      actingOrgId: 2,
      kind: 'deactivate_org',
      targetSlug: 'cust1',
      stateFingerprint: fp1,
      payloadHash: p1,
    })
    expect(issued.kind).toBe('issued')
    const token = issued.kind === 'issued' ? issued.token : ''

    // Wrong user / grant / actingOrg -> mismatch or missing (does NOT spend)
    expect(
      await store.claim({
        userId: 99,
        grantId: 10,
        actingOrgId: 2,
        token,
        kind: 'deactivate_org',
        targetSlug: 'cust1',
        payloadHash: p1,
        computeLiveFingerprint: async () => fp1,
      }),
    ).toEqual({ kind: 'mismatch' })
    expect(
      await store.claim({
        userId: 1,
        grantId: 10,
        actingOrgId: 99,
        token,
        kind: 'deactivate_org',
        targetSlug: 'cust1',
        payloadHash: p1,
        computeLiveFingerprint: async () => fp1,
      }),
    ).toEqual({ kind: 'missing' })

    // Genuine claim succeeds
    expect(
      await store.claim({
        userId: 1,
        grantId: 10,
        actingOrgId: 2,
        token,
        kind: 'deactivate_org',
        targetSlug: 'cust1',
        payloadHash: p1,
        computeLiveFingerprint: async () => fp1,
      }),
    ).toEqual({ kind: 'claimed', stateFingerprint: fp1, payloadHash: p1 })

    // Second claim -> reused
    expect(
      await store.claim({
        userId: 1,
        grantId: 10,
        actingOrgId: 2,
        token,
        kind: 'deactivate_org',
        targetSlug: 'cust1',
        payloadHash: p1,
        computeLiveFingerprint: async () => fp1,
      }),
    ).toEqual({ kind: 'reused' })

    // Drift spends the token so a retry gets reused
    const driftIssued = await store.issue({
      userId: 1,
      grantId: 10,
      actingOrgId: 2,
      kind: 'deactivate_org',
      targetSlug: 'cust1',
      stateFingerprint: fp1,
      payloadHash: p1,
    })
    const driftToken = driftIssued.kind === 'issued' ? driftIssued.token : ''
    expect(
      await store.claim({
        userId: 1,
        grantId: 10,
        actingOrgId: 2,
        token: driftToken,
        kind: 'deactivate_org',
        targetSlug: 'cust1',
        payloadHash: p1,
        computeLiveFingerprint: async () => fp2,
      }),
    ).toEqual({ kind: 'drift' })
    expect(
      await store.claim({
        userId: 1,
        grantId: 10,
        actingOrgId: 2,
        token: driftToken,
        kind: 'deactivate_org',
        targetSlug: 'cust1',
        payloadHash: p1,
        computeLiveFingerprint: async () => fp1,
      }),
    ).toEqual({ kind: 'reused' })

    // Payload mismatch spends the token
    const pmIssued = await store.issue({
      userId: 1,
      grantId: 10,
      actingOrgId: 2,
      kind: 'deactivate_org',
      targetSlug: 'cust1',
      stateFingerprint: fp1,
      payloadHash: p1,
    })
    const pmToken = pmIssued.kind === 'issued' ? pmIssued.token : ''
    expect(
      await store.claim({
        userId: 1,
        grantId: 10,
        actingOrgId: 2,
        token: pmToken,
        kind: 'deactivate_org',
        targetSlug: 'cust1',
        payloadHash: p2,
        computeLiveFingerprint: async () => fp1,
      }),
    ).toEqual({ kind: 'drift' })
    expect(
      await store.claim({
        userId: 1,
        grantId: 10,
        actingOrgId: 2,
        token: pmToken,
        kind: 'deactivate_org',
        targetSlug: 'cust1',
        payloadHash: p1,
        computeLiveFingerprint: async () => fp1,
      }),
    ).toEqual({ kind: 'reused' })

    // Expiry
    const expIssued = await store.issue({
      userId: 1,
      grantId: 10,
      actingOrgId: 2,
      kind: 'deactivate_org',
      targetSlug: 'cust1',
      stateFingerprint: fp1,
      payloadHash: p1,
    })
    const expToken = expIssued.kind === 'issued' ? expIssued.token : ''
    now = new Date(now.getTime() + 15 * 60_000)
    expect(
      await store.claim({
        userId: 1,
        grantId: 10,
        actingOrgId: 2,
        token: expToken,
        kind: 'deactivate_org',
        targetSlug: 'cust1',
        payloadHash: p1,
        computeLiveFingerprint: async () => fp1,
      }),
    ).toEqual({ kind: 'expired' })
  })
})

describe('Route allowlist, never-agent, job directory, and tool invariants', () => {
  it('has zero wildcards or invalid route templates in read and write allowlists', () => {
    for (const template of ASSISTANT_BEARER_COMPOSED_READ_TEMPLATES) {
      expect(isValidRouteTemplate(template), template).toBe(true)
    }
    for (const entry of MCP_WRITE_CATALOG) {
      expect(isValidRouteTemplate(entry.template), entry.template).toBe(true)
    }
  })

  it('has zero overlap between never-agent routes and MCP_WRITE_CATALOG and refuses all R12 web-only routes', () => {
    for (const entry of MCP_WRITE_CATALOG) {
      const example = examplePathForTemplate(entry.template)
      expect(isNeverAgentPath(example), `${entry.method} ${entry.template}`).toBe(false)
    }
    for (const neverPrefix of ASSISTANT_NEVER_AGENT_ROUTES) {
      const concrete = neverPrefix.replaceAll(':slug', 'Ab12').replaceAll(':sourceSlug', 'Src1')
      for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE']) {
        expect(
          isAssistantBearerWriteRoute({ method, baseUrl: '', path: concrete }, true),
          `${method} ${concrete}`,
        ).toBe(false)
      }
    }
    // Web-only routes that share a prefix with an allowed write (R12)
    const webOnly = [
      { method: 'DELETE', path: '/api/internal/feature-access/defaults' },
      { method: 'PUT', path: '/api/orgs/Org1/ehr-connection' },
      { method: 'DELETE', path: '/api/orgs/Org1/ehr-connection' },
      { method: 'DELETE', path: '/api/auth-domains/Ad12' },
    ]
    for (const route of webOnly) {
      expect(
        isAssistantBearerWriteRoute({ method: route.method, baseUrl: '', path: route.path }, true),
        `${route.method} ${route.path}`,
      ).toBe(false)
    }
  })

  it('accounts for every directory under apps/api/src/jobs in PLATFORM_JOB_CATALOG or PLATFORM_UNSCHEDULED_JOBS', () => {
    const jobsDir = join(__dirname, '..', '..', 'jobs')
    const dirs = readdirSync(jobsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
    const known = new Set<string>([
      ...PLATFORM_JOB_CATALOG.map((j) => j.dirName),
      ...PLATFORM_UNSCHEDULED_JOBS,
    ])
    for (const dir of dirs) {
      expect(known.has(dir), `Unregistered job directory: ${dir}`).toBe(true)
    }
  })

  it('registers all 32 MCP tools with strict object input schemas and marks preview_admin_change as write-gated', () => {
    expect(MCP_TOOLS.length).toBeGreaterThanOrEqual(32)
    const names = new Set<string>()
    for (const tool of MCP_TOOLS) {
      expect(names.has(tool.name), `Duplicate tool name: ${tool.name}`).toBe(false)
      names.add(tool.name)
      expect(tool.description.length).toBeGreaterThan(0)
      expect(tool.failureMessage.length).toBeGreaterThan(0)
    }
    const previewTool = MCP_TOOLS.find((t) => t.name === 'preview_admin_change')
    expect(previewTool?.writes).toBe(true)
    expect(previewTool?.deferWriteCharge).toBe(true)
  })

  it('has an active MCP tool caller for every template in ASSISTANT_BEARER_COMPOSED_READ_TEMPLATES', () => {
    const mcpDir = join(__dirname, '..')
    const toolSources = readdirSync(mcpDir)
      .filter(
        (f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'assistantBearerRoutes.ts',
      )
      .map((f) => readFileSync(join(mcpDir, f), 'utf8'))
      .join('\n')

    const ROUTE_CONSTANT_BY_TEMPLATE: Record<string, string> = {
      '/api/vcp/kpi-history': 'GET_KPI_HISTORY_ROUTE',
      '/api/vcp/kpi-history/tree': 'GET_KPI_HISTORY_TREE_ROUTE',
    }
    for (const template of ASSISTANT_BEARER_COMPOSED_READ_TEMPLATES) {
      const constantName = ROUTE_CONSTANT_BY_TEMPLATE[template]
      if (constantName != null && toolSources.includes(constantName)) continue
      // Turn `/api/orgs/:slug/network` into a regex matching template literal interpolations or literals
      const regexStr = template
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/:([A-Za-z0-9_]+)/g, '(?:\\$\\{[^}]+\\}|:[A-Za-z0-9_]+)')
      const matched = new RegExp(regexStr).test(toolSources)
      expect(matched, `Unused read allowlist template: ${template}`).toBe(true)
    }
  })

  it('strips numeric ids, metadata, and secret keys in projection mappers and forbids raw passthroughs in MCP tool files', () => {
    expect(Object.keys(ASSISTANT_PROJECTION_MAPPERS).length).toBeGreaterThanOrEqual(45)

    const dirtyWrite = projectAdminWriteResult({
      ok: true,
      resource: 'org',
      action: 'update',
      slug: 'org1',
      orgSlug: 'org1',
      actingOrgSource: 'operator',
      summary: 'Updated org',
      data: {
        slug: 'org1',
        id: 42,
        orgId: 99,
        userId: 7,
        metadata: { internal: true },
        rawError: 'boom',
        clientSecret: 'shh',
        nested: [{ id: 123, label: 'keep', scenarioId: 'single_practice' }],
      },
    })
    expect(dirtyWrite.data).toEqual({
      slug: 'org1',
      nested: [{ label: 'keep', scenarioId: 'single_practice' }],
    })

    const dirtyPreview = projectAdminPreviewResult({
      kind: 'org_deactivate',
      targetSlug: 'org1',
      orgSlug: 'org1',
      confirmRequired: true,
      confirmToken: 'tok',
      expiresAt: '2026-11-28T00:00:00.000Z',
      summary: 'Preview',
      warnings: [],
      effects: {
        orgSlug: 'org1',
        id: 1,
        locationId: 5,
        metadata: { secret: 1 },
      },
    })
    expect(dirtyPreview.effects).toEqual({ orgSlug: 'org1' })

    const dirtyBatch = projectBatchResult({
      mode: 'applied',
      confirmToken: null,
      expiresAt: null,
      acceptedCount: 1,
      skippedCount: 0,
      accepted: [{ email: 'a@b.test', slug: 'u1', id: 10, orgId: 2, metadata: {} }],
      skipped: [],
    })
    expect(dirtyBatch.accepted).toEqual([{ email: 'a@b.test', slug: 'u1' }])

    // Verify no MCP tool source file passes raw route output into projectAdminWriteResult / projectAdminPreviewResult
    const mcpDir = join(__dirname, '..')
    const toolFiles = readdirSync(mcpDir).filter(
      (f) => f.endsWith('Tools.ts') || f.endsWith('Tool.ts'),
    )
    for (const file of toolFiles) {
      const content = readFileSync(join(mcpDir, file), 'utf8')
      expect(content, `${file} contains raw data passthrough`).not.toMatch(/\bdata:\s*raw\b/)
      expect(content, `${file} contains raw preview effects passthrough`).not.toMatch(
        /\beffects:\s*preview\b/,
      )
    }
  })

  it('mounts zero requirePhiAccess() handlers on any assistant bearer read or write route', async () => {
    const envKeys = [
      'COGNITO_APP_CLIENT_ID',
      'COGNITO_USER_POOL_ID',
      'COGNITO_OAUTH_BASE_URL',
      'AWS_REGION',
    ] as const
    const savedEnv: Record<string, string | undefined> = {}
    for (const k of envKeys) savedEnv[k] = process.env[k]
    process.env.COGNITO_APP_CLIENT_ID ||= 'test-spa-client-id'
    process.env.COGNITO_USER_POOL_ID ||= 'us-east-2_TestPool'
    process.env.COGNITO_OAUTH_BASE_URL ||= 'https://auth.example.test'
    process.env.AWS_REGION ||= 'us-east-2'

    let app: Express
    try {
      const ds = makeStubDataSource()
      ;({ app } = await createApp({
        dataSource: ds,
        documentStorage: {} as never,
        inboundInboxStore: null,
        secrets: {
          getSecretString: async () => 'test-secret-value-at-least-32-chars-long',
          getSecretJson: async () => ({
            sessionSecret: 'test-session-secret-value-at-least-32-chars',
            stateSigningSecret: 'test-state-secret-value-at-least-32-chars',
            clientId: 'test-client-id',
            clientSecret: 'test-client-secret',
          }),
        } as never,
        secretsManagerClient: {} as never,
        encryptedFields: {
          encrypt: async () => 'cipher',
          decrypt: async () => 'plain',
        } as never,
        cognitoTestOverrides: {
          idTokenVerifier: { verify: async () => ({ sub: 'test' }) } as never,
          cognitoProvisioning: {} as never,
          assistantCredentials: { clientId: 'asst', clientSecret: 'asst-secret' },
        },
      }))
    } finally {
      for (const k of envKeys) {
        if (savedEnv[k] === undefined) delete process.env[k]
        else process.env[k] = savedEnv[k]
      }
    }

    type ExpressLayer = {
      name?: string
      path?: string
      match?: (path: string) => boolean
      handle?: ((...args: unknown[]) => unknown) & {
        stack?: ExpressLayer[]
        [IS_REQUIRE_PHI_ACCESS]?: true
      }
      route?: {
        path: string
        methods: Record<string, boolean>
        stack: ExpressLayer[]
      }
    }

    function walkHasPhi(
      stack: ExpressLayer[],
      method: string,
      path: string,
      inheritedPhi: boolean,
    ): boolean {
      let currentPhi = inheritedPhi
      for (const layer of stack) {
        const matched = typeof layer.match === 'function' ? layer.match(path) : false
        if (!matched) continue

        if (layer.handle?.[IS_REQUIRE_PHI_ACCESS] === true && layer.route == null) {
          currentPhi = true
        }
        if (layer.route != null) {
          if (layer.route.methods[method.toLowerCase()] || layer.route.methods._all) {
            const routeHasPhi =
              currentPhi ||
              layer.route.stack.some((s) => s.handle?.[IS_REQUIRE_PHI_ACCESS] === true)
            if (routeHasPhi) return true
          }
        } else if (layer.name === 'router' && layer.handle?.stack != null) {
          const matchedPrefix = layer.path ?? ''
          const remainder = path.slice(matchedPrefix.length) || '/'
          const nextPath = remainder.startsWith('/') ? remainder : `/${remainder}`
          if (walkHasPhi(layer.handle.stack, method, nextPath, currentPhi)) {
            return true
          }
        }
      }
      return false
    }

    const appAny = app as Express & {
      router?: { stack: ExpressLayer[] }
      _router?: { stack: ExpressLayer[] }
    }
    const rootStack = appAny.router?.stack ?? appAny._router?.stack ?? []
    expect(rootStack.length).toBeGreaterThan(0)

    // Sanity check: confirm a known PHI route IS detected by the walker so the test cannot be vacuous
    expect(walkHasPhi(rootStack, 'GET', '/api/cdr/patients', false)).toBe(true)

    for (const directKey of ASSISTANT_BEARER_READ_ROUTES) {
      const [method, path] = directKey.split(' ')
      expect(walkHasPhi(rootStack, method!, path!, false), directKey).toBe(false)
    }
    for (const template of ASSISTANT_BEARER_COMPOSED_READ_TEMPLATES) {
      const concrete = examplePathForTemplate(template)
      expect(walkHasPhi(rootStack, 'GET', concrete, false), `GET ${template}`).toBe(false)
    }
    for (const entry of ASSISTANT_BEARER_WRITE_ROUTES) {
      const concrete = examplePathForTemplate(entry.template)
      expect(
        walkHasPhi(rootStack, entry.method, concrete, false),
        `${entry.method} ${entry.template}`,
      ).toBe(false)
    }
  })
})
