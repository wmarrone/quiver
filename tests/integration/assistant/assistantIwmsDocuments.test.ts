import type { IncomingMessage, ServerResponse } from 'node:http'
import request from 'supertest'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import {
  DOCUMENT_HOST_TYPE_BY_KEY,
  DOCUMENT_STATUS_BY_KEY,
  DOCUMENT_TYPE_BY_KEY,
  generateSlug,
  ORG_NOT_MEMBER_READ_ONLY,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { Document } from '../../../apps/api/src/entities/Document'
import { Location } from '../../../apps/api/src/entities/Location'
import { createComposedRequest } from '../../../apps/api/src/mcp/composeRequest'
import type { DocumentStorageService } from '../../../apps/api/src/services/documents/DocumentStorageService'
import { dispatchComposed } from '../../../apps/api/src/mcp/composedGet'
import { ORG_NOT_MEMBER_RECORD_DETAIL } from '../../../apps/api/src/mcp/mcpToolContract'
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
const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code
const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const supportService = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const locationHost = DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code
const contractType = DOCUMENT_TYPE_BY_KEY.get('contract')!.code
const pendingStatus = DOCUMENT_STATUS_BY_KEY.get('pending')!.code
const storedStatus = DOCUMENT_STATUS_BY_KEY.get('stored')!.code
const CROSS_ORG_DENIED = '/problems/cross-org-denied'

type ToolBody = {
  isError?: boolean
  structuredContent?: {
    status?: number
    body?: { slug?: string; title?: string; documentType?: string; notes?: string | null } | null
    problem?: { type?: string }
    confirmToken?: string
    error?: string
  }
}

describeDb('integration: assistant IWMS documents', () => {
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

  const mcp = async (who: ConnectedAssistant, name: string, args: unknown) => {
    const res = await request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${who.access}`)
      .send({
        jsonrpc: '2.0',
        id: ++id,
        method: 'tools/call',
        params: { name, arguments: args },
      })
    return res.body as { result?: ToolBody }
  }

  const connect = (orgId: number, local: string, admin = true) =>
    connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      orgId,
      `${local}@${generateSlug()}.documents.test`,
      { write: true, admin },
    )

  async function seedLocation(orgId: number): Promise<Location> {
    return AppDataSource.getRepository(Location).save(
      Object.assign(new Location(), {
        orgId,
        name: 'Document clinic',
        type: 'physical',
        operatingUnitId: null,
        deactivatedAt: null,
      }),
    )
  }

  async function seedDocument(
    orgId: number,
    locationId: number,
    status: 'pending' | 'stored' = 'stored',
  ): Promise<Document> {
    return AppDataSource.getRepository(Document).save(
      Object.assign(new Document(), {
        orgId,
        hostType: locationHost,
        hostId: locationId,
        documentType: contractType,
        status: status === 'pending' ? pendingStatus : storedStatus,
        title: 'Lease',
        fileName: 'lease.pdf',
        contentType: 'application/pdf',
        byteSize: '1024',
        storageKey: `documents/${generateSlug()}/lease.pdf`,
        notes: 'original',
        uploadedByUserId: null,
        deactivatedAt: null,
      }),
    )
  }

  async function reload(docId: number): Promise<Document> {
    const row = await AppDataSource.getRepository(Document).findOneBy({ id: docId })
    if (row == null) throw new Error(`document ${docId} missing`)
    return row
  }

  async function assistantRows(userId: number) {
    return AppDataSource.getRepository(AuditLog).find({
      where: { actorUserId: userId },
      order: { id: 'ASC' },
    })
  }

  beforeAll(async () => {
    settings = await holdAssistantSettings()
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ASSISTANT_REDIRECT_ALLOW
    const sys = await seedOrg(AppDataSource, { name: 'Document audit', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    await setAssistantSetting('platform.assistant_mcp_write', true)
    const documentStorage = {
      getExpiresInSeconds: () => 300,
      presignPost: async () => ({ url: 'https://example.invalid/post', fields: { key: 'k' } }),
      presignGet: async () => 'https://example.invalid/get',
      headObject: async () => ({
        exists: false,
        contentLength: null,
        contentType: null,
        versionId: null,
        etag: null,
      }),
      getObjectPrefix: async () => null,
      openObjectRead: async () => null,
    } as unknown as DocumentStorageService
    const started = await createIntegrationApp(AppDataSource, { documentStorage })
    app = started.app
    signingKey = started.idTokenSigningKey
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    await settings?.release()
  })

  it('AC1 and AC4 match a web session and keep the stored file', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'Doc AC1', type: practiceType })
    const who = await connect(practice.id)
    const location = await seedLocation(practice.id)
    const webDoc = await seedDocument(practice.id, location.id)
    const agentDoc = await seedDocument(practice.id, location.id)
    const fields = { documentType: 'license', title: 'Lease 2026', notes: 'superseded' }

    const web = await who.agent.patch(`/api/documents/${webDoc.slug}`).send(fields)
    expect(web.status).toBe(200)
    const agent = await mcp(who, 'update_iwms_record', {
      resource: 'document',
      slug: agentDoc.slug,
      data: fields,
    })
    expect(agent.result?.isError).toBe(false)
    expect(agent.result?.structuredContent?.body).toMatchObject(fields)
    expect(web.body).toMatchObject(fields)

    const webGone = await who.agent.delete(`/api/documents/${webDoc.slug}`)
    expect(webGone.status).toBe(204)
    const preview = await mcp(who, 'preview_iwms_deactivation', {
      resource: 'document',
      slug: agentDoc.slug,
    })
    const token = preview.result?.structuredContent?.confirmToken
    expect(token).toMatch(/^[a-f0-9]{64}$/)
    const deactivated = await mcp(who, 'deactivate_iwms_record', {
      resource: 'document',
      slug: agentDoc.slug,
      confirmToken: token,
    })
    expect(deactivated.result?.isError).toBe(false)

    const webRow = await reload(webDoc.id)
    const agentRow = await reload(agentDoc.id)
    expect(webRow.deactivatedAt).not.toBeNull()
    expect(agentRow.deactivatedAt).not.toBeNull()
    expect(webRow.storageKey).toBe(webDoc.storageKey)
    expect(agentRow.storageKey).toBe(agentDoc.storageKey)

    const listed = await who.agent.get('/api/documents')
    const visible = (listed.body as { slug: string }[]).map((row) => row.slug)
    expect(visible).not.toContain(webDoc.slug)
    expect(visible).not.toContain(agentDoc.slug)
    const kept = await who.agent.get('/api/documents?includeDeactivated=true')
    const slugs = (kept.body as { slug: string }[]).map((row) => row.slug)
    expect(slugs).toContain(webDoc.slug)
    expect(slugs).toContain(agentDoc.slug)
  })

  it('AC2 denies a portfolio read edge with no header and allows admin, Support Service, and own-org writes', async () => {
    const network = await seedOrg(AppDataSource, { name: 'Doc AC2 network', type: networkType })
    const member = await seedOrg(AppDataSource, { name: 'Doc AC2 member', type: practiceType })
    const partner = await seedOrg(AppDataSource, { name: 'Doc AC2 partner', type: supportType })
    await seedRelationship(AppDataSource, {
      sourceOrgId: network.id,
      targetOrgId: member.id,
      context: portfolio,
    })
    await seedRelationship(AppDataSource, {
      sourceOrgId: partner.id,
      targetOrgId: member.id,
      context: supportService,
    })
    const location = await seedLocation(member.id)
    const deniedDoc = await seedDocument(member.id, location.id)
    const adminDoc = await seedDocument(member.id, location.id)
    const adminDoomed = await seedDocument(member.id, location.id)
    const partnerDoc = await seedDocument(member.id, location.id)
    const partnerDoomed = await seedDocument(member.id, location.id)
    const reader = await connect(network.id, 'reader', false)

    const looked = await mcp(reader, 'preview_iwms_deactivation', {
      resource: 'document',
      slug: deniedDoc.slug,
    })
    expect(looked.result?.structuredContent?.confirmToken).toMatch(/^[a-f0-9]{64}$/)
    const read = await reader.agent.get(`/api/documents/${deniedDoc.slug}`)
    expect(read.status).toBe(200)
    const deniedUpdate = await mcp(reader, 'update_iwms_record', {
      resource: 'document',
      slug: deniedDoc.slug,
      data: { title: 'Nope' },
    })
    const deniedDelete = await mcp(reader, 'deactivate_iwms_record', {
      resource: 'document',
      slug: deniedDoc.slug,
      confirmToken: looked.result?.structuredContent?.confirmToken,
    })
    for (const result of [deniedUpdate.result, deniedDelete.result]) {
      expect(result?.isError).toBe(true)
      expect(result?.structuredContent).toEqual({
        type: ORG_NOT_MEMBER_READ_ONLY,
        status: 403,
        detail: ORG_NOT_MEMBER_RECORD_DETAIL,
        slug: member.slug,
        readable: true,
      })
    }
    const still = await reload(deniedDoc.id)
    expect(still.title).toBe('Lease')
    expect(still.deactivatedAt).toBeNull()

    const rejected = await mcp(reader, 'update_iwms_record', {
      resource: 'document',
      slug: deniedDoc.slug,
      data: { title: 'Nope' },
      practiceSlug: 'other',
    })
    expect(rejected.result?.isError).toBe(true)
    expect(rejected.result?.structuredContent?.error).toContain('practiceSlug')

    const admin = await connect(network.id, 'admin', true)
    const adminUpdate = await mcp(admin, 'update_iwms_record', {
      resource: 'document',
      slug: adminDoc.slug,
      data: { title: 'Admin lease' },
    })
    expect(adminUpdate.result?.isError).toBe(false)
    expect((await reload(adminDoc.id)).title).toBe('Admin lease')
    const adminPreview = await mcp(admin, 'preview_iwms_deactivation', {
      resource: 'document',
      slug: adminDoomed.slug,
    })
    const adminGone = await mcp(admin, 'deactivate_iwms_record', {
      resource: 'document',
      slug: adminDoomed.slug,
      confirmToken: adminPreview.result?.structuredContent?.confirmToken,
    })
    expect(adminGone.result?.isError).toBe(false)
    const adminRow = await reload(adminDoomed.id)
    expect(adminRow.deactivatedAt).not.toBeNull()
    expect(adminRow.storageKey).toBe(adminDoomed.storageKey)

    const ss = await connect(partner.id, 'partner', false)
    const ssUpdate = await mcp(ss, 'update_iwms_record', {
      resource: 'document',
      slug: partnerDoc.slug,
      data: { title: 'Partner lease' },
    })
    expect(ssUpdate.result?.isError).toBe(false)
    expect((await reload(partnerDoc.id)).title).toBe('Partner lease')
    const ssPreview = await mcp(ss, 'preview_iwms_deactivation', {
      resource: 'document',
      slug: partnerDoomed.slug,
    })
    const ssGone = await mcp(ss, 'deactivate_iwms_record', {
      resource: 'document',
      slug: partnerDoomed.slug,
      confirmToken: ssPreview.result?.structuredContent?.confirmToken,
    })
    expect(ssGone.result?.isError).toBe(false)
    const partnerRow = await reload(partnerDoomed.id)
    expect(partnerRow.deactivatedAt).not.toBeNull()
    expect(partnerRow.storageKey).toBe(partnerDoomed.storageKey)

    const own = await connect(member.id, 'own')
    const ownDoc = await seedDocument(member.id, location.id)
    const ownUpdate = await mcp(own, 'update_iwms_record', {
      resource: 'document',
      slug: ownDoc.slug,
      data: { title: 'Own lease' },
    })
    expect(ownUpdate.result?.isError).toBe(false)
    expect((await reload(ownDoc.id)).title).toBe('Own lease')
  })

  it('AC2 refuses a switched read edge and allows a switched admin and Support Service session', async () => {
    const network = await seedOrg(AppDataSource, { name: 'Doc AC2b network', type: networkType })
    const member = await seedOrg(AppDataSource, { name: 'Doc AC2b member', type: practiceType })
    const partner = await seedOrg(AppDataSource, { name: 'Doc AC2b partner', type: supportType })
    await seedRelationship(AppDataSource, {
      sourceOrgId: network.id,
      targetOrgId: member.id,
      context: portfolio,
    })
    await seedRelationship(AppDataSource, {
      sourceOrgId: partner.id,
      targetOrgId: member.id,
      context: supportService,
    })
    const location = await seedLocation(member.id)
    const stored = await seedDocument(member.id, location.id)
    const doomed = await seedDocument(member.id, location.id)
    const reader = await connect(network.id, 'switch-reader', false)
    const denied = await reader.agent
      .patch(`/api/documents/${stored.slug}`)
      .set('X-Org-Context', member.slug)
      .send({ title: 'Switched' })
    expect(denied.status).toBe(403)
    expect(denied.body.type).toBe(CROSS_ORG_DENIED)
    expect((await reload(stored.id)).title).toBe('Lease')

    const admin = await connect(network.id, 'switch-admin', true)
    const allowed = await admin.agent
      .patch(`/api/documents/${stored.slug}`)
      .set('X-Org-Context', member.slug)
      .send({ title: 'Switched admin' })
    expect(allowed.status).toBe(200)
    const adminDelete = await admin.agent
      .delete(`/api/documents/${doomed.slug}`)
      .set('X-Org-Context', member.slug)
    expect(adminDelete.status).toBe(204)
    const adminRow = await reload(doomed.id)
    expect(adminRow.deactivatedAt).not.toBeNull()
    expect(adminRow.storageKey).toBe(doomed.storageKey)

    const ssDoc = await seedDocument(member.id, location.id)
    const ssDoomed = await seedDocument(member.id, location.id)
    const ss = await connect(partner.id, 'switch-ss', false)
    const partnerWrite = await ss.agent
      .patch(`/api/documents/${ssDoc.slug}`)
      .set('X-Org-Context', member.slug)
      .send({ title: 'Switched partner' })
    expect(partnerWrite.status).toBe(200)
    const partnerDelete = await ss.agent
      .delete(`/api/documents/${ssDoomed.slug}`)
      .set('X-Org-Context', member.slug)
    expect(partnerDelete.status).toBe(204)
    const partnerRow = await reload(ssDoomed.id)
    expect(partnerRow.deactivatedAt).not.toBeNull()
    expect(partnerRow.storageKey).toBe(ssDoomed.storageKey)

    const ownDoc = await seedDocument(member.id, location.id)
    const own = await connect(member.id, 'switch-own')
    const ownPatch = await own.agent
      .patch(`/api/documents/${ownDoc.slug}`)
      .set('X-Org-Context', member.slug)
      .send({ title: 'Own headed' })
    expect(ownPatch.status).toBe(200)
    const ownDelete = await own.agent
      .delete(`/api/documents/${ownDoc.slug}`)
      .set('X-Org-Context', member.slug)
    expect(ownDelete.status).toBe(204)
    const ownRow = await reload(ownDoc.id)
    expect(ownRow.deactivatedAt).not.toBeNull()
    expect(ownRow.storageKey).toBe(ownDoc.storageKey)
  })

  it('AC3 allows composed upload and confirm, and keeps content and direct Bearer calls off', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'Doc AC3', type: practiceType })
    const who = await connect(practice.id, 'ac3')
    const location = await seedLocation(practice.id)
    const pending = await seedDocument(practice.id, location.id, 'pending')
    const before = await AppDataSource.getRepository(Document).count({
      where: { orgId: practice.id },
    })
    const createBody = {
      hostType: 'location',
      hostSlug: location.slug,
      documentType: 'contract',
      title: 'Uploaded',
      fileName: 'up.pdf',
      contentType: 'application/pdf',
      byteSize: 1024,
    }

    const directCreate = await request(app)
      .post('/api/documents')
      .set('Authorization', `Bearer ${who.access}`)
      .send(createBody)
    const directConfirm = await request(app)
      .post(`/api/documents/${pending.slug}/confirm`)
      .set('Authorization', `Bearer ${who.access}`)
      .send({})
    const directContent = await request(app)
      .get(`/api/documents/${pending.slug}/content`)
      .set('Authorization', `Bearer ${who.access}`)
    const directPatch = await request(app)
      .patch(`/api/documents/${pending.slug}`)
      .set('Authorization', `Bearer ${who.access}`)
      .send({ title: 'Direct' })
    const directDelete = await request(app)
      .delete(`/api/documents/${pending.slug}`)
      .set('Authorization', `Bearer ${who.access}`)
    for (const res of [directCreate, directConfirm, directContent, directPatch, directDelete]) {
      expect(res.status).toBe(401)
    }

    const callId = () => generateSlug().toLowerCase().padEnd(16, '0').slice(0, 16)
    const composedCreate = await dispatchComposed(
      handle,
      createComposedRequest({
        url: '/api/documents',
        method: 'POST',
        body: JSON.stringify(createBody),
        mcpCallId: callId(),
        authorization: `Bearer ${who.access}`,
        remoteAddress: '203.0.113.10',
      }),
      undefined,
    )
    const composedConfirm = await dispatchComposed(
      handle,
      createComposedRequest({
        url: `/api/documents/${pending.slug}/confirm`,
        method: 'POST',
        body: '{}',
        mcpCallId: callId(),
        authorization: `Bearer ${who.access}`,
        remoteAddress: '203.0.113.10',
      }),
      undefined,
    )
    const composedContent = await dispatchComposed(
      handle,
      createComposedRequest({
        url: `/api/documents/${pending.slug}/content`,
        method: 'GET',
        mcpCallId: callId(),
        authorization: `Bearer ${who.access}`,
        remoteAddress: '203.0.113.10',
      }),
      undefined,
    )
    expect(composedCreate.status).toBe(201)
    expect(composedConfirm.status).toBe(404)
    expect(composedContent.status).toBe(401)
    expect(
      await AppDataSource.getRepository(Document).count({ where: { orgId: practice.id } }),
    ).toBe(before + 1)
    expect((await reload(pending.id)).status).toBe(pendingStatus)

    const created = await mcp(who, 'create_iwms_record', {
      resource: 'document',
      data: { title: 'Nope' },
    })
    expect(created.result?.isError).toBe(true)
  })

  it('AC5 writes attempt, then the document audit, then the result', async () => {
    const practice = await seedOrg(AppDataSource, { name: 'Doc AC5', type: practiceType })
    const who = await connect(practice.id, 'ac5')
    const location = await seedLocation(practice.id)
    const updated = await seedDocument(practice.id, location.id)
    const removed = await seedDocument(practice.id, location.id)

    const beforeUpdate = (await assistantRows(who.userId)).length
    const update = await mcp(who, 'update_iwms_record', {
      resource: 'document',
      slug: updated.slug,
      data: { title: 'Audited' },
    })
    expect(update.result?.isError).toBe(false)
    const updateRows = (await assistantRows(who.userId))
      .slice(beforeUpdate)
      .filter((row) => row.action === 'assistant.mcp' || row.action === 'DOCUMENT_UPDATED')
    expect(updateRows.map((row) => row.action)).toEqual([
      'assistant.mcp',
      'DOCUMENT_UPDATED',
      'assistant.mcp',
    ])
    expect(updateRows[0]?.details).toMatchObject({
      phase: 'attempt',
      writeOp: 'update',
      targetSlug: updated.slug,
    })
    expect(updateRows[1]?.details).toMatchObject({
      assistant: {
        via: 'mcp',
        grantSlug: expect.any(String),
        oauthClientId: expect.any(String),
        mcpCallId: expect.any(String),
      },
    })
    expect(updateRows[2]?.details).toMatchObject({ phase: 'result', writeOp: 'update' })
    const updateCall = (updateRows[0]?.details as { mcpCallId: string }).mcpCallId
    expect(
      (updateRows[1]?.details as { assistant: { mcpCallId: string } }).assistant.mcpCallId,
    ).toBe(updateCall)
    expect((updateRows[2]?.details as { mcpCallId: string }).mcpCallId).toBe(updateCall)

    const preview = await mcp(who, 'preview_iwms_deactivation', {
      resource: 'document',
      slug: removed.slug,
    })
    const beforeDelete = (await assistantRows(who.userId)).length
    const deactivated = await mcp(who, 'deactivate_iwms_record', {
      resource: 'document',
      slug: removed.slug,
      confirmToken: preview.result?.structuredContent?.confirmToken,
    })
    expect(deactivated.result?.isError).toBe(false)
    const deleteRows = (await assistantRows(who.userId))
      .slice(beforeDelete)
      .filter((row) => row.action === 'assistant.mcp' || row.action === 'DOCUMENT_DELETED')
    expect(deleteRows.map((row) => row.action)).toEqual([
      'assistant.mcp',
      'DOCUMENT_DELETED',
      'assistant.mcp',
    ])
    expect(deleteRows[0]?.details).toMatchObject({ phase: 'attempt', writeOp: 'deactivate' })
    expect(deleteRows[1]?.details).toMatchObject({
      assistant: {
        via: 'mcp',
        grantSlug: expect.any(String),
        oauthClientId: expect.any(String),
        mcpCallId: expect.any(String),
      },
    })
    expect(deleteRows[2]?.details).toMatchObject({ phase: 'result', writeOp: 'deactivate' })
    const deleteCall = (deleteRows[0]?.details as { mcpCallId: string }).mcpCallId
    expect(
      (deleteRows[1]?.details as { assistant: { mcpCallId: string } }).assistant.mcpCallId,
    ).toBe(deleteCall)
    expect((deleteRows[2]?.details as { mcpCallId: string }).mcpCallId).toBe(deleteCall)
  })
})
