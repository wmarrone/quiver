import type { IncomingMessage, ServerResponse } from 'node:http'
import express, { type NextFunction, type Request, type Response } from 'express'
import request from 'supertest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  IWMS_GET_RESOURCES,
  IWMS_LIST_RESOURCES,
  listIwmsRecordsInputSchema,
  type IwmsListResource,
  type LocationResponse,
} from '@quiver/types'
import type { Principal } from '../../types/principal'
import { executeGetPractice, GET_PRACTICE_DESCRIPTION } from '../getPracticeTool'
import { IWMS_LIST_CHAR_CAP } from '../iwmsListCap'
import {
  LOCATION_FIELDS,
  REMOVAL_BY_RESOURCE,
  WRITE_RESPONSE_RESOURCE,
  redactIwmsBody,
  removalResources,
  type FieldClassification,
  type RemovalNode,
} from '../iwmsRedaction'
import {
  IWMS_WRITE_OUTCOME_UNKNOWN,
  redactReplayResult,
  runIwmsWrite,
  type PreparedIwmsWrite,
} from '../iwmsWriteTool'
import { executeGetIwmsRecord, GET_IWMS_RECORD_DESCRIPTION } from '../getIwmsRecordTool'
import { executeListIwmsRecords, LIST_IWMS_RECORDS_DESCRIPTION } from '../listIwmsRecordsTool'
import { executeListPractices, LIST_PRACTICES_DESCRIPTION } from '../listPracticesTool'
import { CREATE_IWMS_RECORD_DESCRIPTION } from '../createIwmsRecordTool'
import { UPDATE_IWMS_RECORD_DESCRIPTION } from '../updateIwmsRecordTool'
import {
  hashIdempotencyData,
  IDEMPOTENCY_IN_PROGRESS,
  IDEMPOTENCY_MISMATCH,
} from '../../services/assistant/assistantWriteIdempotency'
import { projectToolProblem } from '../mcpToolProblem'
import { serializedToolResultLength } from '../mcpToolResult'
import type { McpToolContext } from '../mcpToolContract'
import { MemoryAssistantLimiter } from '../../services/assistant/assistantLimiter'
import { createAssistantMcpRouter } from '../../routes/assistantMcp'

const ORG_ID = 91001
const ROW_ID = 81001

type ExtraScalar = LocationResponse & { surprise: string }
type WithWidget = LocationResponse & { widget: { id: number; name: string } }

// @ts-expect-error surprise has no classification
const extraScalar: FieldClassification<ExtraScalar> = LOCATION_FIELDS
// @ts-expect-error an object field cannot be keep
const widgetKeep: FieldClassification<WithWidget> = { ...LOCATION_FIELDS, widget: 'keep' }
// prettier-ignore
// @ts-expect-error the nested object type omits id
const widgetNested: FieldClassification<WithWidget> = { ...LOCATION_FIELDS, widget: { nested: { name: 'keep' } } }
void extraScalar
void widgetKeep
void widgetNested

function walkStrip(node: RemovalNode, found: string[] = []): string[] {
  for (const key of node.strip) found.push(key)
  for (const child of Object.values(node.nested)) walkStrip(child, found)
  return found
}

function keyTree(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => keyTree(item))
  if (value != null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value as Record<string, unknown>)) {
      out[key] = keyTree((value as Record<string, unknown>)[key])
    }
    return out
  }
  return typeof value
}

function leakedKey(value: unknown, banned: ReadonlySet<number>): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = leakedKey(item, banned)
      if (hit != null) return hit
    }
    return null
  }
  if (value == null || typeof value !== 'object') return null
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (typeof child === 'number' && banned.has(child)) return key
    const hit = leakedKey(child, banned)
    if (hit != null) return hit
  }
  return null
}

function stamp(req: IncomingMessage): void {
  ;(req as IncomingMessage & { principal?: Principal }).principal = {
    effectiveOrgId: 4,
    effectiveOrgSlug: 'home',
  } as Principal
}

function respond(status: number, body: unknown) {
  return (req: IncomingMessage, res: ServerResponse) => {
    stamp(req)
    res.statusCode = status
    res.end(JSON.stringify(body))
  }
}

function ctx(partial: Partial<McpToolContext> & Pick<McpToolContext, 'handle'>): McpToolContext {
  return {
    authorization: 'Bearer tok',
    remoteAddress: '203.0.113.10',
    input: {},
    actingOrgId: null,
    effectiveActingOrgId: 3,
    ...partial,
  }
}

const location = {
  id: ROW_ID,
  slug: 'site1',
  orgId: ORG_ID,
  ownerOrgSlug: 'home',
  ownerName: 'Home',
  ownerEhrSystem: 3,
  ownerEhrPracticeId: 'ehr-practice-keep',
  name: 'North',
  type: 'physical',
  taxId: 'tax-keep',
  internalCode: 'code-keep',
  hours: [{ dayOfWeek: 1, opensAt: '08:00', closesAt: '17:00', isClosed: false }],
  tagSlugs: ['north'],
  ehrLinks: [
    {
      slug: 'link1',
      locationSlug: 'site1',
      ehrId: 'ehr-clinic-keep',
      ehrName: null,
      isCdrPrimary: true,
      deactivatedAt: null,
    },
  ],
  backgroundWork: {
    slug: 'work1',
    kind: 'vcp.precompute',
    status: 'pending',
    outcome: null,
    attempt: 1,
    availableAt: '2026-01-01T00:00:00.000Z',
    claimedAt: null,
    finishedAt: null,
  },
}

const fixtures: Record<IwmsListResource, unknown> = {
  location,
  operating_unit: {
    id: ROW_ID,
    slug: 'unit1',
    orgId: ORG_ID,
    ownerOrgSlug: 'home',
    ownerName: 'Home',
    ownerEhrSystem: 3,
    ownerEhrPracticeId: 'ehr-practice-keep',
    name: 'Group',
    memberLeafUnits: [{ slug: 'leaf', name: 'Leaf', ownerOrgSlug: 'home', ownerName: 'Home' }],
    memberLocations: [{ slug: 'site1', name: 'North', ownerOrgSlug: 'home', ownerName: 'Home' }],
  },
  location_tag: {
    id: ROW_ID,
    slug: 'tag1',
    orgId: ORG_ID,
    ownerOrgSlug: 'home',
    ownerName: 'Home',
    ownerEhrSystem: 3,
    ownerEhrPracticeId: 'ehr-practice-keep',
    name: 'North',
  },
  org_profile: {
    id: ROW_ID,
    slug: 'profile1',
    orgId: ORG_ID,
    taxId: 'tax-keep',
    legalNames: ['Home LLC'],
    notes: 'profile notes',
    ownerContactName: 'Pat Child',
    primaryContactTitle: 'Office manager',
  },
  contact: {
    id: ROW_ID,
    slug: 'person1',
    orgId: ORG_ID,
    firstName: 'Ada',
    lastName: 'Lovelace',
    email: 'ada@example.test',
  },
  vendor: { id: ROW_ID, slug: 'vendor1', orgId: ORG_ID, name: 'Supply' },
  equipment: {
    id: ROW_ID,
    slug: 'equip1',
    orgId: ORG_ID,
    serialNumber: 'serial-keep',
    locationSlugs: ['site1'],
  },
  vendor_contract: {
    id: ROW_ID,
    slug: 'contract1',
    orgId: ORG_ID,
    accountNumber: 'account-keep',
    vendorSlug: 'vendor1',
    vendorName: 'Child Lease Co',
    vendorDeactivated: false,
    contactName: 'Pat Child',
    contactTitle: 'Office manager',
    contactDeactivated: false,
    documentCount: 2,
    hasPendingDocument: true,
    steps: [
      {
        slug: 'step1',
        effectiveDate: '2027-01-01',
        amountCents: '120000',
        note: 'January increase',
      },
    ],
  },
  ops_license: {
    id: ROW_ID,
    slug: 'license1',
    orgId: ORG_ID,
    licenseNumber: 'LIC-1',
    contactName: 'Pat Child',
    contactTitle: 'Office manager',
    contactDeactivated: true,
    appliesToLocationSlugs: ['site1'],
  },
  document: {
    id: ROW_ID,
    slug: 'doc1',
    orgId: ORG_ID,
    title: 'Lease',
    documentType: 'lease',
    notes: 'renew',
    hostSlug: 'site1',
  },
}

const FIELD_SHAPES: Record<IwmsListResource, unknown> = {
  location: {
    slug: 'string',
    ownerOrgSlug: 'string',
    ownerName: 'string',
    ownerEhrSystem: 'number',
    ownerEhrPracticeId: 'string',
    name: 'string',
    type: 'string',
    taxId: 'string',
    internalCode: 'string',
    hours: [{ dayOfWeek: 'number', opensAt: 'string', closesAt: 'string', isClosed: 'boolean' }],
    tagSlugs: ['string'],
    ehrLinks: [
      {
        slug: 'string',
        locationSlug: 'string',
        ehrId: 'string',
        ehrName: 'object',
        isCdrPrimary: 'boolean',
        deactivatedAt: 'object',
      },
    ],
    backgroundWork: {
      slug: 'string',
      kind: 'string',
      status: 'string',
      outcome: 'object',
      attempt: 'number',
      availableAt: 'string',
      claimedAt: 'object',
      finishedAt: 'object',
    },
  },
  operating_unit: {
    slug: 'string',
    ownerOrgSlug: 'string',
    ownerName: 'string',
    ownerEhrSystem: 'number',
    ownerEhrPracticeId: 'string',
    name: 'string',
    memberLeafUnits: [
      { slug: 'string', name: 'string', ownerOrgSlug: 'string', ownerName: 'string' },
    ],
    memberLocations: [
      { slug: 'string', name: 'string', ownerOrgSlug: 'string', ownerName: 'string' },
    ],
  },
  location_tag: {
    slug: 'string',
    ownerOrgSlug: 'string',
    ownerName: 'string',
    ownerEhrSystem: 'number',
    ownerEhrPracticeId: 'string',
    name: 'string',
  },
  org_profile: {
    slug: 'string',
    taxId: 'string',
    legalNames: ['string'],
    notes: 'string',
    ownerContactName: 'string',
    primaryContactTitle: 'string',
  },
  contact: {
    slug: 'string',
    firstName: 'string',
    lastName: 'string',
    email: 'string',
  },
  vendor: { slug: 'string', name: 'string' },
  equipment: { slug: 'string', serialNumber: 'string', locationSlugs: ['string'] },
  vendor_contract: {
    slug: 'string',
    accountNumber: 'string',
    vendorSlug: 'string',
    vendorName: 'string',
    vendorDeactivated: 'boolean',
    contactName: 'string',
    contactTitle: 'string',
    contactDeactivated: 'boolean',
    documentCount: 'number',
    hasPendingDocument: 'boolean',
    steps: [{ slug: 'string', effectiveDate: 'string', amountCents: 'string', note: 'string' }],
  },
  ops_license: {
    slug: 'string',
    licenseNumber: 'string',
    contactName: 'string',
    contactTitle: 'string',
    contactDeactivated: 'boolean',
    appliesToLocationSlugs: ['string'],
  },
  document: {
    slug: 'string',
    title: 'string',
    documentType: 'string',
    notes: 'string',
    hostSlug: 'string',
  },
}

const AUDIT_BANNED_KEYS = new Set(['id', 'orgId', 'taxId', 'accountNumber', 'body'])
const AUDIT_SENTINELS = [
  'tax-keep',
  'account-keep',
  'serial-keep',
  'ext-sentinel',
  String(ORG_ID),
  String(ROW_ID),
]

function assertDetailsClean(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) assertDetailsClean(item)
    return
  }
  if (value == null || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    expect(AUDIT_BANNED_KEYS.has(key)).toBe(false)
    if (typeof child === 'string') {
      for (const sentinel of AUDIT_SENTINELS) expect(child).not.toContain(sentinel)
    }
    assertDetailsClean(child)
  }
}

function mcpApp(
  handle: (req: IncomingMessage, res: ServerResponse) => void,
  audits: Array<{ action: string; details: Record<string, unknown> }>,
) {
  const app = express()
  app.use(express.json())
  app.use((req: Request, _res: Response, next: NextFunction) => {
    req.audit = {
      log: async (event: { action: string; details?: Record<string, unknown> }) => {
        audits.push({ action: event.action, details: event.details ?? {} })
      },
    } as never
    next()
  })
  app.use(
    '/mcp',
    createAssistantMcpRouter({
      flagOn: async () => true,
      bearer: {
        authenticate: async (req: Request, _res: Response, next: NextFunction) => {
          req.principal = {
            homeUserId: 7,
            homeOrgId: 1,
            actingAsUserId: null,
            authn: {
              method: 'assistant_bearer',
              via: 'direct',
              grantId: 11,
              grantSlug: 'grantslug',
              oauthClientId: 'assistant-client',
            },
          } as never
          next()
        },
      } as never,
      limiter: new MemoryAssistantLimiter(),
      handle,
    }),
  )
  return app
}

function withoutIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => withoutIds(item))
  if (value == null || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'id' || key === 'orgId') continue
    out[key] = withoutIds(child)
  }
  return out
}

describe('IWMS redaction', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('gives every list resource a removal node and strips only id and orgId', () => {
    for (const resource of IWMS_LIST_RESOURCES) {
      const node = REMOVAL_BY_RESOURCE[resource]
      expect(node).toBeDefined()
      const keys = walkStrip(node)
      expect(keys.length).toBeGreaterThan(0)
      expect(node.strip.has('id')).toBe(true)
      expect(node.strip.has('orgId')).toBe(true)
      for (const key of keys) expect(key === 'id' || key === 'orgId').toBe(true)
    }
    expect(WRITE_RESPONSE_RESOURCE.operating_unit_members).toBe('operating_unit')
    expect(WRITE_RESPONSE_RESOURCE.document).toBe('document')
    expect(removalResources()).toEqual([...IWMS_LIST_RESOURCES])
  })

  it('copies an unknown object, array, and scalar', () => {
    expect(
      redactIwmsBody(
        { id: ROW_ID, orgId: ORG_ID, slug: 's', extra: { label: 'keep' }, tags: ['a'], note: 'n' },
        'location_tag',
      ),
    ).toEqual({ slug: 's', extra: { label: 'keep' }, tags: ['a'], note: 'n' })
  })

  it('projects a non-record problem and drops non-string fields', () => {
    expect(projectToolProblem(500, null)).toEqual({ status: 500, problem: { status: 500 } })
    expect(projectToolProblem(400, 'nope')).toEqual({ status: 400, problem: { status: 400 } })
    expect(projectToolProblem(403, { title: 'No' })).toEqual({
      status: 403,
      problem: { title: 'No', status: 403 },
    })
    expect(projectToolProblem(404, { type: '/problems/not-found', status: 'x' })).toEqual({
      status: 404,
      problem: { type: '/problems/not-found', status: 404 },
    })
  })

  it('returns a new value and does not mutate the route body', () => {
    const input = structuredClone(location)
    const before = structuredClone(input)
    const redacted = redactIwmsBody(input, 'location') as Record<string, unknown>
    expect(input).toEqual(before)
    redacted.name = 'changed'
    ;(redacted.hours as unknown[])[0] = { dayOfWeek: 9 }
    ;(redacted.tagSlugs as string[]).push('other')
    expect(input).toEqual(before)
    expect(redacted).not.toHaveProperty('id')
    expect(redacted).not.toHaveProperty('orgId')
  })

  it('keeps content and nested field names for every resource', () => {
    const banned = new Set([ORG_ID, ROW_ID])
    for (const resource of IWMS_LIST_RESOURCES) {
      const redacted = redactIwmsBody(fixtures[resource], resource)
      expect(redacted).toEqual(withoutIds(fixtures[resource]))
      expect(leakedKey(redacted, banned)).toBeNull()
    }
    for (const resource of IWMS_LIST_RESOURCES) {
      expect(keyTree(redactIwmsBody(fixtures[resource], resource))).toEqual(FIELD_SHAPES[resource])
    }
    expect(
      keyTree(
        redactIwmsBody(fixtures.operating_unit, WRITE_RESPONSE_RESOURCE.operating_unit_members),
      ),
    ).toEqual(FIELD_SHAPES.operating_unit)
    expect(keyTree(redactIwmsBody(fixtures.document, WRITE_RESPONSE_RESOURCE.document))).toEqual(
      FIELD_SHAPES.document,
    )
  })

  it('logs nothing about the body', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    redactIwmsBody(location, 'location')
    const text = [...error.mock.calls, ...log.mock.calls].flat().join(' ')
    expect(text).not.toContain(String(ORG_ID))
    expect(text).not.toContain('tax-keep')
  })
})

describe('IWMS read tool results', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('strips ids on list and get and keeps content', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const banned = new Set([ORG_ID, ROW_ID])
    for (const resource of IWMS_LIST_RESOURCES) {
      const listed = await executeListIwmsRecords(
        ctx({
          input: { resource },
          handle: respond(
            200,
            resource === 'org_profile' ? fixtures[resource] : [fixtures[resource]],
          ),
        }),
      )
      expect(listed.kind).toBe('ok')
      if (listed.kind !== 'ok') return
      const body = (listed.body as { body: unknown }).body
      expect(body).toEqual(
        resource === 'org_profile'
          ? withoutIds(fixtures[resource])
          : [withoutIds(fixtures[resource])],
      )
      expect(leakedKey(listed.body, banned)).toBeNull()
    }
    for (const resource of IWMS_GET_RESOURCES) {
      const got = await executeGetIwmsRecord(
        ctx({
          input: { resource, slug: 'abc' },
          handle: respond(200, fixtures[resource]),
        }),
      )
      expect(got.kind).toBe('ok')
      if (got.kind !== 'ok') return
      expect((got.body as { body: unknown }).body).toEqual(withoutIds(fixtures[resource]))
      expect(leakedKey(got.body, banned)).toBeNull()
    }
    const logged = [...error.mock.calls, ...log.mock.calls].flat().join(' ')
    expect(logged).not.toContain(String(ORG_ID))
    expect(logged).not.toContain('tax-keep')
  })

  it('writes an assistant.mcp row for a successful read without the route body', async () => {
    const audits: Array<{ action: string; details: Record<string, unknown> }> = []
    const app = mcpApp((req, res) => {
      stamp(req)
      res.statusCode = 200
      res.end(
        JSON.stringify([
          {
            ...location,
            accountNumber: 'account-keep',
            serialNumber: 'serial-keep',
          },
        ]),
      )
    }, audits)
    const res = await request(app)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'list_iwms_records', arguments: { resource: 'location' } },
      })
    expect(res.status).toBe(200)
    expect(res.body.result.isError).toBeFalsy()
    const returned = res.body.result.structuredContent.body[0]
    expect(returned.taxId).toBe('tax-keep')
    expect(returned.accountNumber).toBe('account-keep')
    expect(returned).not.toHaveProperty('id')
    expect(returned).not.toHaveProperty('orgId')
    expect(audits.map((row) => row.action)).toEqual(['assistant.mcp'])
    expect(audits[0]?.details).toMatchObject({
      mcpTool: 'list_iwms_records',
      iwmsResource: 'location',
      grantSlug: 'grantslug',
    })
    assertDetailsClean(audits[0]?.details)
    expect(JSON.stringify(audits[0]?.details)).not.toContain('tax-keep')
  })

  it('measures the cap after redaction', async () => {
    const count = 400
    const seed = Array.from({ length: count }, () => ({
      id: ROW_ID,
      orgId: ORG_ID,
      slug: 's',
      name: 'n',
      notes: '',
    }))
    const bare = serializedToolResultLength({
      body: redactIwmsBody(seed, 'location_tag'),
      truncated: false,
      hint: null,
    })
    const full = serializedToolResultLength({ body: seed, truncated: false, hint: null })
    const delta = full - bare
    expect(delta).toBeGreaterThan(50)
    const pad = Math.floor((IWMS_LIST_CHAR_CAP - 50 - bare) / count)
    expect(pad).toBeGreaterThan(0)
    const notes = 'x'.repeat(pad)
    const rows = seed.map((row) => ({ ...row, notes }))
    const redactedLength = serializedToolResultLength({
      body: redactIwmsBody(rows, 'location_tag'),
      truncated: false,
      hint: null,
    })
    const rawLength = serializedToolResultLength({ body: rows, truncated: false, hint: null })
    expect(redactedLength).toBeLessThanOrEqual(IWMS_LIST_CHAR_CAP)
    expect(rawLength).toBeGreaterThan(IWMS_LIST_CHAR_CAP)
    const fitted = await executeListIwmsRecords(
      ctx({ input: { resource: 'location_tag' }, handle: respond(200, rows) }),
    )
    expect(fitted).toMatchObject({
      kind: 'ok',
      body: { truncated: false, hint: null },
    })
    expect((fitted as { body: { body: unknown[] } }).body.body).toHaveLength(count)
    const huge = await executeListIwmsRecords(
      ctx({
        input: { resource: 'contact' },
        handle: respond(200, [
          { id: ROW_ID, orgId: ORG_ID, slug: 'a', notes: 'z'.repeat(20_000) },
          { id: ROW_ID, orgId: ORG_ID, slug: 'b', notes: 'z'.repeat(IWMS_LIST_CHAR_CAP) },
        ]),
      }),
    )
    expect(huge.kind).toBe('ok')
    if (huge.kind !== 'ok') return
    const capped = huge.body as { body: { slug?: string; id?: number }[]; truncated: boolean }
    expect(capped.truncated).toBe(true)
    expect(capped.body.every((row) => row.id == null && row.slug !== 'b')).toBe(true)
  })

  it('projects read errors and drops detail and extensions', async () => {
    for (const status of [403, 500]) {
      const outcome = await executeListIwmsRecords(
        ctx({
          input: { resource: 'equipment' },
          handle: respond(status, {
            type: '/problems/example',
            title: 'No',
            status,
            detail: 'Practice not found: secret-slug',
            orgId: ORG_ID,
          }),
        }),
      )
      expect(outcome).toMatchObject({
        kind: 'failed',
        body: {
          status,
          problem: { type: '/problems/example', title: 'No', status },
        },
      })
      expect(JSON.stringify(outcome)).not.toContain('secret-slug')
      expect(JSON.stringify(outcome)).not.toContain(String(ORG_ID))
    }
    const rejected = listIwmsRecordsInputSchema.safeParse({
      resource: 'contact',
      practiceSlug: 'secret-slug',
    })
    expect(rejected.success).toBe(false)

    for (const status of [403, 500]) {
      const problem = {
        type: '/problems/example',
        title: 'No',
        status,
        detail: 'Practice not found: secret-slug',
        extensions: { orgId: ORG_ID, marker: 'ext-sentinel' },
      }
      const got = await executeGetIwmsRecord(
        ctx({
          input: { resource: 'location', slug: 'site1' },
          handle: respond(status, problem),
        }),
      )
      expect(got).toEqual({
        kind: 'failed',
        principal: { effectiveOrgId: 4, effectiveOrgSlug: 'home' },
        body: { status, problem: { type: '/problems/example', title: 'No', status } },
        audit: { iwmsResource: 'location' },
      })
      expect(JSON.stringify(got)).not.toContain('secret-slug')
      expect(JSON.stringify(got)).not.toContain('ext-sentinel')
      expect(JSON.stringify(got)).not.toContain(String(ORG_ID))

      const listed = await executeListPractices(
        ctx({
          handle: respond(status, problem),
        }),
      )
      expect(listed).toEqual({
        kind: 'failed',
        principal: { effectiveOrgId: 4, effectiveOrgSlug: 'home' },
        body: { status, problem: { type: '/problems/example', title: 'No', status } },
      })
      expect(JSON.stringify(listed)).not.toContain('secret-slug')
      expect(JSON.stringify(listed)).not.toContain('ext-sentinel')
      expect(JSON.stringify(listed)).not.toContain(String(ORG_ID))
    }
  })

  it('returns the fixed list_practices failure on timeout and does not echo input', async () => {
    const audits: Array<{ action: string; details: Record<string, unknown> }> = []
    const app = mcpApp(() => undefined, audits)
    const res = await request(app)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'list_practices',
          arguments: {},
          echo: 'secret-slug',
        },
      })
    expect(res.status).toBe(200)
    expect(res.body.result.isError).toBe(true)
    expect(res.body.result.structuredContent).toEqual({
      error: 'The practice list did not finish.',
    })
    expect(JSON.stringify(res.body.result)).not.toContain('secret-slug')
    expect(audits).toEqual([])
  }, 12_000)
})

describe('practice tools', () => {
  it('drops list_practices id and redacts a successful sibling', async () => {
    const listed = await executeListPractices(
      ctx({
        handle: (req, res) => {
          stamp(req)
          res.end(
            JSON.stringify({
              practices: [{ orgSlug: 'home', name: 'Home', orgId: ORG_ID }],
            }),
          )
        },
      }),
    )
    expect(listed).toMatchObject({
      kind: 'ok',
      body: { practices: [{ slug: 'home', name: 'Home' }] },
    })
    expect(leakedKey((listed as { body: unknown }).body, new Set([ORG_ID]))).toBeNull()

    const partial = await executeGetPractice(
      ctx({
        input: { practiceSlug: 'home' },
        handle: (req, res) => {
          stamp(req)
          const url = req.url ?? ''
          if (url.startsWith('/api/org-profile')) {
            res.end(
              JSON.stringify({ id: ROW_ID, orgId: ORG_ID, taxId: 'tax-keep', slug: 'profile1' }),
            )
            return
          }
          if (url.startsWith('/api/locations')) {
            res.statusCode = 500
            res.end(
              JSON.stringify({
                type: '/problems/upstream',
                title: 'Down',
                detail: 'secret-slug',
                orgId: ORG_ID,
              }),
            )
            return
          }
          res.end(JSON.stringify([]))
        },
      }),
    )
    expect(partial.kind).toBe('failed')
    if (partial.kind !== 'failed') return
    expect(partial.body).toEqual({
      practice: { taxId: 'tax-keep', slug: 'profile1' },
      locations: {
        status: 500,
        problem: { type: '/problems/upstream', title: 'Down', status: 500 },
      },
      operatingUnits: [],
    })
    expect(leakedKey(partial.body, new Set([ORG_ID, ROW_ID]))).toBeNull()
  })
})

describe('write redaction', () => {
  const create: PreparedIwmsWrite = {
    tool: 'create_iwms_record',
    resource: 'location_tag',
    writeOp: 'create',
    method: 'POST',
    path: '/api/location-tags',
    body: '{"name":"North"}',
  }

  function writeCtx(
    status: number,
    body: unknown,
    audit?: McpToolContext['audit'],
  ): McpToolContext {
    return ctx({
      handle: (_req, res) => {
        res.statusCode = status
        res.end(JSON.stringify(body))
      },
      audit: audit ?? (async () => undefined),
    })
  }

  it('strips location tag, members, and document successes', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const tag = await runIwmsWrite(writeCtx(201, fixtures.location_tag), create)
    expect(tag).toEqual({
      kind: 'result',
      body: { body: withoutIds(fixtures.location_tag) },
      isError: false,
    })
    const members = await runIwmsWrite(writeCtx(200, fixtures.operating_unit), {
      ...create,
      tool: 'update_iwms_record',
      resource: 'operating_unit_members',
      writeOp: 'update',
      method: 'PUT',
      path: '/api/operating-units/unit1/members',
    })
    expect((members as { body: { body: unknown } }).body.body).toEqual(
      withoutIds(fixtures.operating_unit),
    )
    const document = await runIwmsWrite(writeCtx(200, fixtures.document), {
      ...create,
      tool: 'update_iwms_record',
      resource: 'document',
      writeOp: 'update',
      method: 'PATCH',
      path: '/api/documents/doc1',
    })
    expect((document as { body: { body: unknown } }).body.body).toEqual(
      withoutIds(fixtures.document),
    )
    const logged = [...error.mock.calls, ...log.mock.calls].flat().join(' ')
    expect(logged).not.toContain(String(ORG_ID))
    expect(logged).not.toContain('tax-keep')
    vi.restoreAllMocks()
  })

  it('redacts only the inner record on replay', async () => {
    const stored = {
      body: { body: fixtures.location_tag, created: true },
      isError: false,
    }
    const replay = redactReplayResult('location_tag', stored)
    expect(replay).toEqual({
      body: { body: withoutIds(fixtures.location_tag), created: true },
      isError: false,
    })
    expect(stored.body.body).toHaveProperty('id', ROW_ID)
    const members = redactReplayResult('operating_unit_members', {
      body: { body: fixtures.operating_unit },
      isError: false,
    })
    expect(members).toEqual({
      body: { body: withoutIds(fixtures.operating_unit) },
      isError: false,
    })
    const document = redactReplayResult('document', {
      body: { body: fixtures.document },
      isError: false,
    })
    expect(document).toEqual({
      body: { body: withoutIds(fixtures.document) },
      isError: false,
    })
    let storedResult: unknown
    const served = await runIwmsWrite(writeCtx(201, fixtures.location_tag), create, {
      claim: async () => ({ kind: 'claimed' }),
      store: async (result) => {
        storedResult = result
      },
      release: async () => undefined,
    })
    expect(served).toEqual({
      kind: 'result',
      body: { body: withoutIds(fixtures.location_tag) },
      isError: false,
    })
    expect(storedResult).toEqual({
      body: { body: withoutIds(fixtures.location_tag) },
      isError: false,
    })
    const replayed = await runIwmsWrite(writeCtx(201, {}), create, {
      claim: async () => ({ kind: 'replay', result: stored }),
      store: async () => undefined,
      release: async () => undefined,
    })
    expect(replayed).toEqual({ kind: 'result', ...replay })
    expect(stored.body.body).toHaveProperty('id', ROW_ID)
    expect(
      redactReplayResult('location_tag', { body: IWMS_WRITE_OUTCOME_UNKNOWN, isError: true }),
    ).toEqual({
      body: IWMS_WRITE_OUTCOME_UNKNOWN,
      isError: true,
    })
    const data = { name: 'North' }
    const binding = { actingOrgId: 3, userId: 7, grantId: 1, resource: 'location_tag' }
    expect(hashIdempotencyData(data, binding)).toBe(hashIdempotencyData({ name: 'North' }, binding))
    expect(hashIdempotencyData(data, binding)).not.toBe(
      hashIdempotencyData(fixtures.location_tag, binding),
    )
    expect(hashIdempotencyData(data, binding)).not.toBe(
      hashIdempotencyData(data, { ...binding, actingOrgId: 4 }),
    )
  })

  it('keeps fixed write errors and drops injected detail', async () => {
    const audits: Record<string, string | number>[] = []
    const owner = await runIwmsWrite(
      writeCtx(
        400,
        {
          type: '/problems/bad-request',
          title: 'Invalid request',
          status: 400,
          detail:
            'ownerPracticeSlug is required when operating as a Network that is not a practice group',
          orgId: ORG_ID,
        },
        async (details) => {
          audits.push(details)
        },
      ),
      create,
    )
    expect(owner).toMatchObject({
      body: {
        status: 400,
        problem: {
          type: '/problems/bad-request',
          title: 'Invalid request',
          status: 400,
          detail:
            'ownerPracticeSlug is required when operating as a Network that is not a practice group',
        },
      },
    })
    expect(JSON.stringify(owner)).not.toContain(String(ORG_ID))
    const extra = await runIwmsWrite(
      writeCtx(400, {
        type: '/problems/bad-request',
        title: 'Invalid request',
        status: 400,
        detail: 'name secret-slug',
        orgId: ORG_ID,
      }),
      create,
    )
    expect(extra).toEqual({
      kind: 'result',
      body: {
        status: 400,
        problem: { type: '/problems/bad-request', title: 'Invalid request', status: 400 },
      },
      isError: true,
    })
    const unknown = await runIwmsWrite(writeCtx(500, { detail: 'secret', orgId: ORG_ID }), create)
    expect(unknown).toMatchObject({ body: IWMS_WRITE_OUTCOME_UNKNOWN })
    const refused = await runIwmsWrite(writeCtx(201, fixtures.location_tag), create, {
      claim: async () => ({ kind: 'refused', result: IDEMPOTENCY_IN_PROGRESS }),
      store: async () => undefined,
      release: async () => undefined,
    })
    expect(refused).toEqual({ kind: 'result', ...IDEMPOTENCY_IN_PROGRESS })
    const mismatch = await runIwmsWrite(writeCtx(201, {}), create, {
      claim: async () => ({ kind: 'refused', result: IDEMPOTENCY_MISMATCH }),
      store: async () => undefined,
      release: async () => undefined,
    })
    expect(mismatch).toEqual({ kind: 'result', ...IDEMPOTENCY_MISMATCH })
    for (const row of audits) {
      expect(row).not.toHaveProperty('orgId')
      expect(row).not.toHaveProperty('taxId')
      expect(row).not.toHaveProperty('accountNumber')
      expect(row).not.toHaveProperty('id')
    }
  })
})

describe('tool descriptions', () => {
  it('does not mention orgId or a numeric id', () => {
    for (const text of [
      LIST_IWMS_RECORDS_DESCRIPTION,
      GET_IWMS_RECORD_DESCRIPTION,
      CREATE_IWMS_RECORD_DESCRIPTION,
      UPDATE_IWMS_RECORD_DESCRIPTION,
      GET_PRACTICE_DESCRIPTION,
      LIST_PRACTICES_DESCRIPTION,
    ]) {
      expect(text).not.toContain('orgId')
      expect(text.toLowerCase()).not.toContain('numeric id')
    }
  })
})
