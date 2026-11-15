import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { IncomingMessage, ServerResponse } from 'node:http'
import request from 'supertest'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import {
  generateSlug,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  ORG_NOT_MEMBER_READ_ONLY,
  RELATIONSHIP_CONTEXT_BY_KEY,
} from '@quiver/types'
import { ASSISTANT_COVERAGE_FILES } from '../../../apps/api/scripts/assistantCoverageFiles'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AssistantDeactivateToken } from '../../../apps/api/src/entities/AssistantDeactivateToken'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { Contact } from '../../../apps/api/src/entities/Contact'
import { Equipment } from '../../../apps/api/src/entities/Equipment'
import { Location } from '../../../apps/api/src/entities/Location'
import { LocationTag } from '../../../apps/api/src/entities/LocationTag'
import { LocationTagAssignment } from '../../../apps/api/src/entities/LocationTagAssignment'
import { OperatingUnit } from '../../../apps/api/src/entities/OperatingUnit'
import { OpsLicense } from '../../../apps/api/src/entities/OpsLicense'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { RateLimitHit } from '../../../apps/api/src/entities/RateLimitHit'
import { UserOperatingUnitGrant } from '../../../apps/api/src/entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { Vendor } from '../../../apps/api/src/entities/Vendor'
import { VendorContract } from '../../../apps/api/src/entities/VendorContract'
import { isAssistantBearerWriteRoute } from '../../../apps/api/src/mcp/assistantBearerWriteRoutes'
import { createComposedRequest } from '../../../apps/api/src/mcp/composeRequest'
import { dispatchComposed } from '../../../apps/api/src/mcp/composedGet'
import { ORG_NOT_MEMBER_RECORD_DETAIL } from '../../../apps/api/src/mcp/mcpToolContract'
import { deactivateTokenKey } from '../../../apps/api/src/services/assistant/assistantDeactivateToken'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import {
  ASSISTANT_REDIRECT_ALLOW,
  connectAssistant,
  setAssistantFlag,
  type ConnectedAssistant,
} from '../helpers/assistantConnect'
import {
  ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS,
  holdAssistantSettings,
  setAssistantSetting,
  type AssistantSettingsHold,
} from '../helpers/assistantSettings'
import { applyIntegrationAuthEnv } from '../helpers/integrationEnv'
import { seedOrg, seedRelationship } from '../seed'
import { describeDb } from '../setup'

const { exchangeAuthorizationCode, refreshWithRefreshToken } = vi.hoisted(() => ({
  exchangeAuthorizationCode: vi.fn(),
  refreshWithRefreshToken: vi.fn(),
}))

vi.mock('../../../apps/api/src/services/auth/tokenExchange', async (importOriginal) => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importOriginal typing */
  const actual =
    await importOriginal<typeof import('../../../apps/api/src/services/auth/tokenExchange')>()
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return { ...actual, exchangeAuthorizationCode, refreshWithRefreshToken }
})

const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const practiceScope = NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code
const unitsScope = NONCLINICAL_SCOPE_BY_KEY.get('units')!.code
const FAKE_TOKEN = 'ab'.repeat(32)

type Resource =
  | 'location_tag'
  | 'contact'
  | 'vendor'
  | 'equipment'
  | 'vendor_contract'
  | 'ops_license'

const DEACTIVATE_ORDER: Resource[] = [
  'location_tag',
  'contact',
  'equipment',
  'vendor_contract',
  'ops_license',
  'vendor',
]

const SEGMENT: Record<Resource, string> = {
  location_tag: 'location-tags',
  contact: 'contacts',
  vendor: 'vendors',
  equipment: 'equipment',
  vendor_contract: 'vendor-contracts',
  ops_license: 'ops-licenses',
}

const ACTION: Record<Resource, string> = {
  location_tag: 'LOCATION_TAG_DEACTIVATED',
  contact: 'CONTACT_DEACTIVATED',
  vendor: 'VENDOR_DEACTIVATED',
  equipment: 'EQUIPMENT_DEACTIVATED',
  vendor_contract: 'VENDOR_CONTRACT_DEACTIVATED',
  ops_license: 'OPS_LICENSE_DEACTIVATED',
}

type ToolBody = {
  isError?: boolean
  structuredContent?: {
    status?: number
    body?: { slug?: string; id?: number } | null
    problem?: { type?: string; status?: number }
    record?: { id?: number; slug?: string; deactivatedAt?: string | null }
    confirmToken?: string
    assignedLocationCount?: number
    dependents?: Record<string, number>
    error?: string
  }
  error?: string
}

describeDb('integration: assistant IWMS deactivate', () => {
  let app: Express
  let signingKey: Parameters<typeof connectAssistant>[1]
  let settings: AssistantSettingsHold | undefined
  let id = 0

  const handle = (req: IncomingMessage, res: ServerResponse) => {
    ;(app as unknown as (a: IncomingMessage, b: ServerResponse, n: () => void) => void)(
      req,
      res,
      () => undefined,
    )
  }

  const post = async (who: ConnectedAssistant, body: unknown) => {
    const res = await request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${who.access}`)
      .send(body)
    return res
  }

  const mcp = async (who: ConnectedAssistant, name: string, args: unknown) => {
    const res = await post(who, {
      jsonrpc: '2.0',
      id: ++id,
      method: 'tools/call',
      params: { name, arguments: args },
    })
    return res.body as { result?: ToolBody; error?: { code?: number; message?: string } }
  }

  const connect = (orgId: number, local: string, admin = true, write = true) =>
    connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      orgId,
      `${local}@${generateSlug()}.deactivate.test`,
      { write, admin },
    )

  beforeAll(async () => {
    settings = await holdAssistantSettings()
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ASSISTANT_REDIRECT_ALLOW
    const sys = await seedOrg(AppDataSource, { name: 'Deactivate audit', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    await setAssistantSetting('platform.assistant_mcp_write', true)
    const started = await createIntegrationApp(AppDataSource)
    app = started.app
    signingKey = started.idTokenSigningKey
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    await settings?.release()
  })

  async function created(who: ConnectedAssistant, resource: string, data: unknown) {
    const res = await mcp(who, 'create_iwms_record', { resource, data })
    expect(res.result?.isError, JSON.stringify(res)).toBe(false)
    const body = res.result?.structuredContent?.body
    expect(body?.slug).toEqual(expect.any(String))
    return body as { slug: string; id: number }
  }

  async function preview(who: ConnectedAssistant, resource: Resource, slug: string) {
    const res = await mcp(who, 'preview_iwms_deactivation', { resource, slug })
    return res.result!
  }

  async function deactivate(
    who: ConnectedAssistant,
    resource: Resource,
    slug: string,
    confirmToken: string,
  ) {
    const res = await mcp(who, 'deactivate_iwms_record', { resource, slug, confirmToken })
    return res
  }

  async function hits(key: string): Promise<number> {
    const row = await AppDataSource.getRepository(RateLimitHit).findOne({
      where: { limitKey: key },
    })
    return row?.hits ?? 0
  }

  function hourKey(userId: number): string {
    return `asst:user:mcp-deactivate:hour:${userId}`
  }

  function writeKey(userId: number): string {
    return `asst:user:mcp-write:min:${userId}`
  }

  async function assistantRows(userId: number) {
    return AppDataSource.getRepository(AuditLog).find({
      where: { actorUserId: userId },
      order: { id: 'ASC' },
    })
  }

  async function stillActive(resource: Resource, slug: string): Promise<boolean> {
    const repo = {
      location_tag: LocationTag,
      contact: Contact,
      vendor: Vendor,
      equipment: Equipment,
      vendor_contract: VendorContract,
      ops_license: OpsLicense,
    }[resource]
    const row = await AppDataSource.getRepository(repo).findOneByOrFail({ slug })
    return row.deactivatedAt == null
  }

  it('AC1 leaves each of the six rows in place with deactivated_at set', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC1 practice', type: practiceType })
    const who = await connect(practice.id, 'ac1')
    const vendor = await created(who, 'vendor', { name: 'AC1 vendor' })
    const made: Record<Resource, string> = {
      location_tag: (await created(who, 'location_tag', { name: 'AC1 tag' })).slug,
      contact: (await created(who, 'contact', { firstName: 'AC1', lastName: 'Person' })).slug,
      vendor: vendor.slug,
      equipment: (
        await created(who, 'equipment', { category: 'business', equipmentType: 'laptop' })
      ).slug,
      vendor_contract: (
        await created(who, 'vendor_contract', {
          scope: 'practice',
          vendorSlug: vendor.slug,
          contractType: 'hvac',
        })
      ).slug,
      ops_license: (
        await created(who, 'ops_license', {
          scope: 'practice',
          licenseType: 'occupancy',
          licenseNumber: 'AC1-1',
        })
      ).slug,
    }
    for (const resource of DEACTIVATE_ORDER) {
      const slug = made[resource]
      const seen = await preview(who, resource, slug)
      expect(seen.isError, resource).toBe(false)
      const token = seen.structuredContent?.confirmToken
      expect(token, resource).toMatch(/^[a-f0-9]{64}$/)
      const done = await deactivate(who, resource, slug, token!)
      expect(done.result?.isError, JSON.stringify(done)).toBe(false)
      expect(await stillActive(resource, slug)).toBe(false)
      const hidden = await who.agent.get(`/api/${SEGMENT[resource]}`)
      const shown = await who.agent.get(`/api/${SEGMENT[resource]}?includeDeactivated=true`)
      const slugs = (body: { slug?: string }[]) => body.map((row) => row.slug)
      expect(slugs(hidden.body)).not.toContain(slug)
      expect(slugs(shown.body)).toContain(slug)
    }
  })

  it('AC2 reports the location tag assignment count and clears those rows', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC2 practice', type: practiceType })
    const who = await connect(practice.id, 'ac2')
    const tag = await created(who, 'location_tag', { name: 'AC2 tag' })
    const location = await created(who, 'location', { name: 'AC2 site', type: 'physical' })
    const locationRow = await AppDataSource.getRepository(Location).findOneByOrFail({
      slug: location.slug,
    })
    const tagRow = await AppDataSource.getRepository(LocationTag).findOneByOrFail({
      slug: tag.slug,
    })
    await AppDataSource.getRepository(LocationTagAssignment).save({
      locationTagId: tagRow.id,
      locationId: locationRow.id,
    })
    const seen = await preview(who, 'location_tag', tag.slug)
    expect(seen.structuredContent?.assignedLocationCount).toBe(1)
    const done = await deactivate(
      who,
      'location_tag',
      tag.slug,
      seen.structuredContent!.confirmToken!,
    )
    expect(done.result?.isError).toBe(false)
    expect(
      await AppDataSource.getRepository(LocationTagAssignment).count({
        where: { locationTagId: tagRow.id },
      }),
    ).toBe(0)
    const audit = (await assistantRows(who.userId)).filter(
      (row) => row.action === 'LOCATION_TAG_DEACTIVATED',
    )
    expect(audit.at(-1)?.details).toMatchObject({ clearedAssignmentCount: 1 })
  })

  it('AC3 refuses a bad confirm token without an attempt row', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC3 practice', type: practiceType })
    const who = await connect(practice.id, 'ac3')
    const other = await connect(practice.id, 'ac3b')
    const tag = await created(who, 'location_tag', { name: 'AC3 tag' })
    const second = await created(who, 'location_tag', { name: 'AC3 other' })
    const seen = await preview(who, 'location_tag', tag.slug)
    const token = seen.structuredContent!.confirmToken!

    const missing = await mcp(who, 'deactivate_iwms_record', {
      resource: 'location_tag',
      slug: tag.slug,
    })
    expect(missing.result?.isError).toBe(true)
    const madeUp = await deactivate(who, 'location_tag', tag.slug, FAKE_TOKEN)
    expect(madeUp.result?.structuredContent?.error).toContain(
      'The confirmation no longer matches this record.',
    )

    await AppDataSource.getRepository(AssistantDeactivateToken).update(
      { token: deactivateTokenKey(token, practice.id) },
      { expiresAt: new Date(0) },
    )
    const expired = await deactivate(who, 'location_tag', tag.slug, token)
    expect(expired.result?.isError).toBe(true)

    const again = await preview(who, 'location_tag', tag.slug)
    const once = again.structuredContent!.confirmToken!
    expect((await deactivate(who, 'location_tag', tag.slug, once)).result?.isError).toBe(false)
    const reused = await deactivate(who, 'location_tag', tag.slug, once)
    expect(reused.result?.structuredContent?.error).toContain(
      'The confirmation no longer matches this record.',
    )

    const fresh = await preview(who, 'location_tag', second.slug)
    const freshToken = fresh.structuredContent!.confirmToken!
    expect((await deactivate(who, 'location_tag', tag.slug, freshToken)).result?.isError).toBe(true)
    expect((await deactivate(who, 'contact', second.slug, freshToken)).result?.isError).toBe(true)
    expect((await deactivate(other, 'location_tag', second.slug, freshToken)).result?.isError).toBe(
      true,
    )
    await AppDataSource.getRepository(AssistantDeactivateToken).update(
      { token: deactivateTokenKey(freshToken, practice.id) },
      { grantId: 1 },
    )
    const third = await created(who, 'location_tag', { name: 'AC3 grant' })
    const grantPreview = await preview(who, 'location_tag', third.slug)
    await AppDataSource.getRepository(AssistantDeactivateToken).update(
      { token: deactivateTokenKey(grantPreview.structuredContent!.confirmToken!, practice.id) },
      { grantId: 9_999_999 },
    )
    expect(
      (
        await deactivate(
          who,
          'location_tag',
          third.slug,
          grantPreview.structuredContent!.confirmToken!,
        )
      ).result?.isError,
    ).toBe(true)

    const driftTag = await created(who, 'location_tag', { name: 'AC3 drift' })
    const driftPreview = await preview(who, 'location_tag', driftTag.slug)
    const hourBefore = await hits(hourKey(who.userId))
    const writeBefore = await hits(writeKey(who.userId))
    await who.agent.patch(`/api/location-tags/${driftTag.slug}`).send({ name: 'AC3 drifted' })
    const drifted = await deactivate(
      who,
      'location_tag',
      driftTag.slug,
      driftPreview.structuredContent!.confirmToken!,
    )
    expect(drifted.result?.structuredContent?.error).toContain(
      'The confirmation no longer matches this record.',
    )
    expect(await hits(hourKey(who.userId))).toBe(hourBefore + 1)
    expect(await hits(writeKey(who.userId))).toBe(writeBefore)
    expect(await stillActive('location_tag', driftTag.slug)).toBe(true)

    const after = (await assistantRows(who.userId)).filter(
      (row) =>
        row.action === 'assistant.mcp' &&
        (row.details as { phase?: string; writeOp?: string }).phase === 'attempt' &&
        (row.details as { writeOp?: string }).writeOp === 'deactivate',
    )
    expect(after.map((row) => (row.details as { targetSlug?: string }).targetSlug)).toEqual([
      tag.slug,
    ])
    expect(await stillActive('location_tag', second.slug)).toBe(true)
  })

  it('AC3 lets exactly one of two concurrent calls deactivate', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC3 race', type: practiceType })
    const who = await connect(practice.id, 'race')
    const tag = await created(who, 'location_tag', { name: 'Race tag' })
    const seen = await preview(who, 'location_tag', tag.slug)
    const token = seen.structuredContent!.confirmToken!
    const [a, b] = await Promise.all([
      deactivate(who, 'location_tag', tag.slug, token),
      deactivate(who, 'location_tag', tag.slug, token),
    ])
    const wins = [a, b].filter((row) => row.result?.isError === false)
    expect(wins).toHaveLength(1)
    expect(await stillActive('location_tag', tag.slug)).toBe(false)
  })

  it('AC3 refuses a read-only grant before claiming a token', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC3 read', type: practiceType })
    const writer = await connect(practice.id, 'writer')
    const reader = await connect(practice.id, 'reader', true, false)
    const tag = await created(writer, 'location_tag', { name: 'Read tag' })
    const seen = await preview(reader, 'location_tag', tag.slug)
    const listed = await post(reader, { jsonrpc: '2.0', id: 1, method: 'tools/list' })
    const names = (listed.body.result.tools as { name: string }[]).map((tool) => tool.name)
    expect(names).toContain('preview_iwms_deactivation')
    expect(names).not.toContain('deactivate_iwms_record')
    const tokens = await AppDataSource.getRepository(AssistantDeactivateToken).count({
      where: { userId: reader.userId },
    })
    const refused = await deactivate(
      reader,
      'location_tag',
      tag.slug,
      seen.structuredContent!.confirmToken!,
    )
    expect(refused.result?.structuredContent?.error).toBe('This connection cannot make changes.')
    expect(
      await AppDataSource.getRepository(AssistantDeactivateToken).count({
        where: { userId: reader.userId },
      }),
    ).toBe(tokens)
    expect(await hits(hourKey(reader.userId))).toBe(0)
    expect(await stillActive('location_tag', tag.slug)).toBe(true)
  })

  it('AC4 deactivates at most one record in one POST', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC4 practice', type: practiceType })
    const who = await connect(practice.id, 'ac4')
    const first = await created(who, 'location_tag', { name: 'AC4 one' })
    const second = await created(who, 'location_tag', { name: 'AC4 two' })
    const a = await preview(who, 'location_tag', first.slug)
    const b = await preview(who, 'location_tag', second.slug)
    const res = await post(who, [
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'deactivate_iwms_record',
          arguments: {
            resource: 'location_tag',
            slug: first.slug,
            confirmToken: a.structuredContent!.confirmToken,
          },
        },
      },
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'deactivate_iwms_record',
          arguments: {
            resource: 'location_tag',
            slug: second.slug,
            confirmToken: b.structuredContent!.confirmToken,
          },
        },
      },
    ])
    const bodies = res.body as { result?: ToolBody }[]
    expect(bodies[0]?.result?.isError).toBe(false)
    expect(bodies[1]?.result?.structuredContent?.error).toBe(
      'Only one deactivation is allowed in a call.',
    )
    expect(await stillActive('location_tag', first.slug)).toBe(false)
    expect(await stillActive('location_tag', second.slug)).toBe(true)
    const secondToken = await AppDataSource.getRepository(AssistantDeactivateToken).findOneByOrFail(
      {
        token: deactivateTokenKey(b.structuredContent!.confirmToken!, practice.id),
      },
    )
    expect(secondToken.claimedAt).toBeNull()
  })

  it('AC5 returns -32000 on the 61st deactivation in an hour', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC5 practice', type: practiceType })
    const who = await connect(practice.id, 'ac5')
    const tag = await created(who, 'location_tag', { name: 'AC5 tag' })
    for (let n = 0; n < 60; n += 1) {
      const res = await deactivate(who, 'location_tag', tag.slug, FAKE_TOKEN)
      expect(res.error, String(n)).toBeUndefined()
      expect(res.result?.isError).toBe(true)
    }
    const blocked = await deactivate(who, 'location_tag', tag.slug, FAKE_TOKEN)
    expect(blocked.error).toMatchObject({ code: -32000, message: 'Rate limit exceeded' })
    expect(await stillActive('location_tag', tag.slug)).toBe(true)
  })

  it('AC5 uses no hour slot for a 404 preview', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC5 miss', type: practiceType })
    const who = await connect(practice.id, 'ac5miss')
    const seen = await preview(who, 'location_tag', 'missingtag')
    expect(seen.isError).toBe(true)
    expect(seen.structuredContent?.status).toBe(404)
    expect(seen.structuredContent?.confirmToken).toBeUndefined()
    expect(await hits(hourKey(who.userId))).toBe(0)
  })

  it('AC6 returns counts and no token when dependents are active', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC6 block', type: practiceType })
    const who = await connect(practice.id, 'ac6')
    const vendor = await created(who, 'vendor', { name: 'Blocked vendor' })
    await who.agent.post('/api/vendor-contracts').send({
      scope: 'practice',
      vendorSlug: vendor.slug,
      contractType: 'hvac',
    })
    const vendorPreview = await preview(who, 'vendor', vendor.slug)
    expect(vendorPreview.structuredContent?.confirmToken).toBeUndefined()
    expect(vendorPreview.structuredContent?.dependents?.activeVendorContractCount).toBeGreaterThan(
      0,
    )

    const contact = await created(who, 'contact', { firstName: 'Blocked', lastName: 'Contact' })
    await who.agent.post('/api/ops-licenses').send({
      scope: 'practice',
      licenseType: 'occupancy',
      licenseNumber: 'AC6',
      contactSlug: contact.slug,
    })
    await who.agent
      .post('/api/vendors')
      .send({ name: 'Defaulted', defaultContactSlug: contact.slug })
    await who.agent.post('/api/vendor-contracts').send({
      scope: 'practice',
      vendorSlug: vendor.slug,
      contractType: 'hvac',
      contactSlug: contact.slug,
    })
    await who.agent.patch('/api/org-profile').send({
      ownerContactSlug: contact.slug,
      primaryContactSlug: contact.slug,
    })
    const contactPreview = await preview(who, 'contact', contact.slug)
    expect(contactPreview.structuredContent?.confirmToken).toBeUndefined()
    expect(contactPreview.structuredContent?.dependents).toMatchObject({
      activeOpsLicenseCount: 1,
      activeOrgProfileCount: 1,
      activeVendorCount: 1,
      activeVendorContractCount: 1,
    })
    expect(await hits(hourKey(who.userId))).toBe(0)
    expect(await stillActive('vendor', vendor.slug)).toBe(true)
    expect(await stillActive('contact', contact.slug)).toBe(true)
  })

  it('AC6 refuses when a dependent appears between preview and claim', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC6 between', type: practiceType })
    const who = await connect(practice.id, 'between')
    const vendor = await created(who, 'vendor', { name: 'Later contract' })
    const seen = await preview(who, 'vendor', vendor.slug)
    expect(seen.structuredContent?.confirmToken).toMatch(/^[a-f0-9]{64}$/)
    await who.agent.post('/api/vendor-contracts').send({
      scope: 'practice',
      vendorSlug: vendor.slug,
      contractType: 'hvac',
    })
    const hourBefore = await hits(hourKey(who.userId))
    const writeBefore = await hits(writeKey(who.userId))
    const refused = await deactivate(
      who,
      'vendor',
      vendor.slug,
      seen.structuredContent!.confirmToken!,
    )
    expect(refused.result?.structuredContent?.error).toContain(
      'Active records still reference this one.',
    )
    expect(refused.result?.structuredContent?.error).toContain('web app')
    const row = await AppDataSource.getRepository(AssistantDeactivateToken).findOneByOrFail({
      token: deactivateTokenKey(seen.structuredContent!.confirmToken!, practice.id),
    })
    expect(row.claimedAt).not.toBeNull()
    expect(await hits(hourKey(who.userId))).toBe(hourBefore + 1)
    expect(await hits(writeKey(who.userId))).toBe(writeBefore)
    expect(await stillActive('vendor', vendor.slug)).toBe(true)
    const attempts = (await assistantRows(who.userId)).filter(
      (entry) =>
        entry.action === 'assistant.mcp' &&
        (entry.details as { targetSlug?: string }).targetSlug === vendor.slug,
    )
    expect(attempts).toEqual([])
  })

  it('AC6 refuses when a dependent appears after claim', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC6 after', type: practiceType })
    const who = await connect(practice.id, 'after')
    const contact = await created(who, 'contact', { firstName: 'After', lastName: 'Claim' })
    const seen = await preview(who, 'contact', contact.slug)
    await who.agent.post('/api/ops-licenses').send({
      scope: 'practice',
      licenseType: 'occupancy',
      licenseNumber: 'AFTER',
      contactSlug: contact.slug,
    })
    const hourBefore = await hits(hourKey(who.userId))
    const writeBefore = await hits(writeKey(who.userId))
    const refused = await deactivate(
      who,
      'contact',
      contact.slug,
      seen.structuredContent!.confirmToken!,
    )
    expect(refused.result?.isError).toBe(true)
    expect(await hits(hourKey(who.userId))).toBe(hourBefore + 1)
    expect(await hits(writeKey(who.userId))).toBe(writeBefore)
    expect(await stillActive('contact', contact.slug)).toBe(true)
  })

  it('AC6 deactivates a vendor and a contact that have no active dependents', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC6 clear', type: practiceType })
    const who = await connect(practice.id, 'clear')
    const vendor = await created(who, 'vendor', { name: 'Clear vendor' })
    const contact = await created(who, 'contact', { firstName: 'Clear', lastName: 'Contact' })
    for (const [resource, slug] of [
      ['vendor', vendor.slug],
      ['contact', contact.slug],
    ] as const) {
      const seen = await preview(who, resource, slug)
      expect(seen.structuredContent?.confirmToken).toMatch(/^[a-f0-9]{64}$/)
      expect(
        (await deactivate(who, resource, slug, seen.structuredContent!.confirmToken!)).result
          ?.isError,
      ).toBe(false)
      expect(await stillActive(resource, slug)).toBe(false)
    }
  })

  it('AC7 matches the web app denial and rejects practiceSlug', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC7 feature', type: practiceType })
    const who = await connect(practice.id, 'feature')
    const tag = await created(who, 'location_tag', { name: 'Feature tag' })
    await AppDataSource.getRepository(OrgFeatureGrant).update(
      { orgId: practice.id, featureKey: 'operational.facilities.manage' },
      { enabled: false },
    )
    const seen = await preview(who, 'location_tag', tag.slug)
    const session = await who.agent.delete(`/api/location-tags/${tag.slug}`)
    const viaAgent = await deactivate(
      who,
      'location_tag',
      tag.slug,
      seen.structuredContent!.confirmToken!,
    )
    expect(viaAgent.result?.structuredContent?.status).toBe(session.status)
    expect(viaAgent.result?.structuredContent?.problem?.type).toBe(session.body.type)
    expect(await stillActive('location_tag', tag.slug)).toBe(true)

    const network = await seedOrg(AppDataSource, { name: 'AC7 network', type: networkType })
    const member = await seedOrg(AppDataSource, { name: 'AC7 member', type: practiceType })
    await seedRelationship(AppDataSource, {
      sourceOrgId: network.id,
      targetOrgId: member.id,
      context: portfolio,
    })
    const memberAdmin = await connect(member.id, 'member')
    const memberTag = await created(memberAdmin, 'location_tag', { name: 'Member tag' })
    const reader = await connect(network.id, 'portfolio', false)
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: reader.userId, orgId: network.id },
      { nonclinicalScope: practiceScope },
    )
    const memberPreview = await preview(reader, 'location_tag', memberTag.slug)
    const memberSession = await reader.agent.delete(`/api/location-tags/${memberTag.slug}`)
    const memberDenied = await deactivate(
      reader,
      'location_tag',
      memberTag.slug,
      memberPreview.structuredContent!.confirmToken!,
    )
    expect(memberSession.status).toBe(403)
    expect(memberSession.body).toMatchObject({
      type: '/problems/cross-org-denied',
      status: 403,
      readable: true,
      slug: member.slug,
    })
    expect(memberDenied.result?.structuredContent).toEqual({
      type: ORG_NOT_MEMBER_READ_ONLY,
      status: 403,
      detail: ORG_NOT_MEMBER_RECORD_DETAIL,
      slug: member.slug,
      readable: true,
    })

    const scoped = await connect(member.id, 'units')
    const unit = await AppDataSource.getRepository(OperatingUnit).save(
      Object.assign(new OperatingUnit(), {
        orgId: member.id,
        name: 'AC7 unit',
        deactivatedAt: null,
      }),
    )
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: scoped.userId, orgId: member.id },
      { nonclinicalScope: unitsScope },
    )
    await AppDataSource.getRepository(UserOperatingUnitGrant).save({
      userId: scoped.userId,
      orgId: member.id,
      operatingUnitId: unit.id,
    })
    const contact = await created(memberAdmin, 'contact', {
      firstName: 'Unit',
      lastName: 'Contact',
    })
    const vendor = await created(memberAdmin, 'vendor', { name: 'Unit vendor' })
    for (const [resource, slug] of [
      ['contact', contact.slug],
      ['vendor', vendor.slug],
    ] as const) {
      const look = await preview(scoped, resource, slug)
      const web = await scoped.agent.delete(`/api/${SEGMENT[resource]}/${slug}`)
      const agent = await deactivate(scoped, resource, slug, look.structuredContent!.confirmToken!)
      expect(agent.result?.structuredContent?.status).toBe(web.status)
      expect(agent.result?.structuredContent?.problem?.type).toBe(web.body.type)
    }

    const foreignContact = await created(memberAdmin, 'contact', {
      firstName: 'Foreign',
      lastName: 'Contact',
    })
    const networkAdmin = await connect(network.id, 'home')
    const missingContact = await preview(networkAdmin, 'contact', foreignContact.slug)
    expect(missingContact.structuredContent?.status).toBe(404)
    const foreignVendor = await created(memberAdmin, 'vendor', { name: 'Foreign vendor' })
    const missingVendor = await preview(networkAdmin, 'vendor', foreignVendor.slug)
    expect(missingVendor.structuredContent?.status).toBe(404)

    const home = await created(who, 'equipment', { category: 'business', equipmentType: 'laptop' })
    const before = (await assistantRows(who.userId)).filter(
      (row) => row.action === 'assistant.mcp',
    ).length
    const badPreview = await mcp(who, 'preview_iwms_deactivation', {
      resource: 'equipment',
      slug: home.slug,
      practiceSlug: 'other',
    })
    const badDeactivate = await mcp(who, 'deactivate_iwms_record', {
      resource: 'equipment',
      slug: home.slug,
      confirmToken: FAKE_TOKEN,
      practiceSlug: 'other',
    })
    expect(badPreview.result?.isError).toBe(true)
    expect(badPreview.result?.structuredContent?.error).toContain('practiceSlug')
    expect(badDeactivate.result?.isError).toBe(true)
    expect(badDeactivate.result?.structuredContent?.error).toContain('practiceSlug')
    const after = (await assistantRows(who.userId)).filter(
      (row) => row.action === 'assistant.mcp',
    ).length
    expect(after).toBe(before)
    expect(await stillActive('equipment', home.slug)).toBe(true)
  })

  it('AC8 keeps human-only deletes off MCP and direct Bearer', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC8 practice', type: practiceType })
    const who = await connect(practice.id, 'ac8')
    const slug = generateSlug()
    const paths = [
      `/api/locations/${slug}`,
      `/api/operating-units/${slug}`,
      '/api/org-profile',
      '/api/org-relationships',
      `/api/org-relationships/${slug}`,
      '/api/external-credentials',
      `/api/external-credentials/${slug}`,
    ]
    for (const path of paths) {
      const before = (await assistantRows(who.userId)).filter((row) =>
        row.action.startsWith('assistant.'),
      ).length
      const direct = await request(app).delete(path).set('Authorization', `Bearer ${who.access}`)
      expect(direct.status, path).toBe(401)
      const after = (await assistantRows(who.userId)).filter((row) =>
        row.action.startsWith('assistant.'),
      ).length
      expect(after, path).toBe(before)
      const callId = generateSlug().toLowerCase().padEnd(16, '0').slice(0, 16)
      const composed = createComposedRequest({
        url: path,
        method: 'DELETE',
        mcpCallId: callId,
        authorization: `Bearer ${who.access}`,
        remoteAddress: '203.0.113.10',
      })
      const res = await dispatchComposed(handle, composed, undefined)
      expect(res.status, path).toBe(403)
    }
  })

  it('AC9 writes attempt then entity then result for each resource', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC9 practice', type: practiceType })
    const who = await connect(practice.id, 'ac9')
    const vendor = await created(who, 'vendor', { name: 'AC9 vendor' })
    const rows: Record<Resource, { slug: string }> = {
      location_tag: await created(who, 'location_tag', { name: 'AC9 tag' }),
      contact: await created(who, 'contact', { firstName: 'AC9', lastName: 'Person' }),
      vendor,
      equipment: await created(who, 'equipment', { category: 'business', equipmentType: 'laptop' }),
      vendor_contract: await created(who, 'vendor_contract', {
        scope: 'practice',
        vendorSlug: vendor.slug,
        contractType: 'hvac',
      }),
      ops_license: await created(who, 'ops_license', {
        scope: 'practice',
        licenseType: 'occupancy',
        licenseNumber: 'AC9',
      }),
    }
    for (const resource of DEACTIVATE_ORDER) {
      const slug = rows[resource].slug
      const before = (await assistantRows(who.userId)).length
      const seen = await preview(who, resource, slug)
      expect((await assistantRows(who.userId)).length).toBe(before)
      const done = await deactivate(who, resource, slug, seen.structuredContent!.confirmToken!)
      expect(done.result?.isError, resource).toBe(false)
      const fresh = (await assistantRows(who.userId)).slice(before)
      const interesting = fresh.filter(
        (row) => row.action === 'assistant.mcp' || row.action === ACTION[resource],
      )
      expect(interesting.map((row) => row.action)).toEqual([
        'assistant.mcp',
        ACTION[resource],
        'assistant.mcp',
      ])
      expect(interesting[0]?.details).toMatchObject({
        phase: 'attempt',
        writeOp: 'deactivate',
        targetSlug: slug,
      })
      expect(interesting[0]?.details).not.toHaveProperty('targetPracticeSlug')
      expect(interesting[1]?.details).toMatchObject({
        assistant: {
          via: 'mcp',
          grantSlug: expect.any(String),
          oauthClientId: expect.any(String),
          mcpCallId: expect.any(String),
        },
      })
      expect(interesting[2]?.details).toMatchObject({ phase: 'result', writeOp: 'deactivate' })
      const attemptCall = (interesting[0]?.details as { mcpCallId: string }).mcpCallId
      const entityCall = (interesting[1]?.details as { assistant: { mcpCallId: string } }).assistant
        .mcpCallId
      const resultCall = (interesting[2]?.details as { mcpCallId: string }).mcpCallId
      expect(entityCall).toBe(attemptCall)
      expect(resultCall).toBe(attemptCall)
    }
  })

  it('AC10 documents deactivation and lists the new files for the branch gate', () => {
    const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..')
    const architecture = readFileSync(join(repoRoot, 'docs/assistant-mcp-architecture.md'), 'utf8')
    const operations = readFileSync(join(repoRoot, 'docs/assistant-mcp-operations.md'), 'utf8')
    for (const text of [architecture, operations]) {
      expect(text).toContain('The record is deactivated, not deleted.')
      expect(text).toContain("tag's location assignments are removed for good")
      expect(text).toContain("There's no undo through the agent; a person restores records.")
      expect(text).toContain('narrower than the web Delete button')
      expect(text).toContain('practice profile')
      expect(text).not.toContain('practiceSlug is required')
    }
    expect(operations).toContain('Thirteen tools')
    expect(operations).toContain('platform.assistant_mcp_deactivate_per_hour')
    for (const file of [
      'apps/api/src/services/assistant/assistantDeactivateToken.ts',
      'apps/api/src/mcp/iwmsDeactivateDependents.ts',
      'apps/api/src/mcp/iwmsDeactivateCopy.ts',
      'apps/api/src/mcp/previewIwmsDeactivationTool.ts',
      'apps/api/src/mcp/deactivateIwmsRecordTool.ts',
      'apps/api/src/mcp/mcpDeactivatePost.ts',
    ]) {
      expect(ASSISTANT_COVERAGE_FILES).toContain(file)
    }
  })

  it('AC11 keeps the six deletes composed-only', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'AC11 practice', type: practiceType })
    const who = await connect(practice.id, 'ac11')
    const slug = 'Ab12'
    for (const segment of Object.values(SEGMENT)) {
      const path = `/api/${segment}/${slug}`
      const before = (await assistantRows(who.userId)).filter((row) =>
        row.action.startsWith('assistant.'),
      ).length
      const direct = await request(app).delete(path).set('Authorization', `Bearer ${who.access}`)
      expect(direct.status, path).toBe(401)
      const after = (await assistantRows(who.userId)).filter((row) =>
        row.action.startsWith('assistant.'),
      ).length
      expect(after, path).toBe(before)
      expect(
        isAssistantBearerWriteRoute(
          { method: 'DELETE', baseUrl: '/api', path: `/${segment}/${slug}` },
          false,
        ),
      ).toBe(false)
      expect(
        isAssistantBearerWriteRoute(
          { method: 'DELETE', baseUrl: '/api', path: `/${segment}/${slug}` },
          true,
        ),
      ).toBe(true)
    }
    const other = createComposedRequest({
      url: `/api/locations/${slug}`,
      method: 'DELETE',
      mcpCallId: 'ac11locationdelete',
      authorization: `Bearer ${who.access}`,
      remoteAddress: '203.0.113.10',
    })
    expect((await dispatchComposed(handle, other, undefined)).status).toBe(403)
  })
})
