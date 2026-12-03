import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ARROW_PATIENT_INTAKE_SLUG, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { WorkflowAccessGrant } from '../../entities/WorkflowAccessGrant'
import { WorkflowAssignment } from '../../entities/WorkflowAssignment'
import { WorkflowAssignmentItem } from '../../entities/WorkflowAssignmentItem'
import { WorkflowDefinition } from '../../entities/WorkflowDefinition'
import { WorkflowResponse } from '../../entities/WorkflowResponse'
import { createWorkflowsController } from '../../controllers/workflowsController'
import { createQuestionnairesRouter } from '../../routes/questionnaires'
import { createGuestRouter } from '../../routes/guest'
import { testPrincipal } from '../testPrincipal'

// Mock guest-rate-limit and external helpers used inside createGuestRouter so we
// exercise the real Express routes & services cleanly without external DB/rate-limit tables.
vi.mock('../../middleware/guestRateLimit', () => ({
  createGuestClaimRateLimitByIp: () => (_req: unknown, _res: unknown, next: () => void) => next(),
  createGuestVerifyRateLimitByIp: () => (_req: unknown, _res: unknown, next: () => void) => next(),
  createGuestMarketingReadRateLimitByIp: () => (_req: unknown, _res: unknown, next: () => void) =>
    next(),
}))

vi.mock('../../middleware/withMinDuration', () => ({
  withMinDuration: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}))

vi.mock('../../services/featureAccess/isFeatureEnabledForOrg', () => ({
  isFeatureEnabledForOrg: vi.fn().mockResolvedValue(true),
}))

const mockFindGrantByRawToken = vi.fn()
const mockTryIncrementGrantUse = vi.fn()
const mockLoadAssignmentItemsWithDefinitions = vi.fn()

vi.mock('../../services/guest/workflowGrantService', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    findGrantByRawToken: (...args: unknown[]) => mockFindGrantByRawToken(...args),
    tryIncrementGrantUse: (...args: unknown[]) => mockTryIncrementGrantUse(...args),
    loadAssignmentItemsWithDefinitions: (...args: unknown[]) =>
      mockLoadAssignmentItemsWithDefinitions(...args),
  }
})

vi.mock('../../middleware/guestPrincipal', () => ({
  createGuestPrincipalMiddleware:
    () => (req: express.Request, _res: express.Response, next: express.NextFunction) => {
      req.guestPrincipal = {
        grantId: 501,
        assignmentId: 901,
        ownerOrgId: 10,
        kiosk: false,
        verifiedAt: new Date(),
      }
      next()
    },
  requireGuestPrincipal: (req: express.Request) => req.guestPrincipal!,
}))

const MINIMAL_SCHEMA = {
  schemaVersion: 1 as const,
  sections: [{ id: 'sec_1', title: 'Section I', order: 1 }],
  questions: [
    {
      id: 'full_name',
      sectionId: 'sec_1',
      order: 1,
      type: 'free_text' as const,
      prompt: 'Full name',
      required: false,
    },
  ],
}

type StoredDef = {
  id: number
  slug: string
  version: number
  title: string
  schema: typeof MINIMAL_SCHEMA
  isPhi: boolean
  isAssignable: boolean
  status: 'draft' | 'published' | 'retired'
  ownerOrgId: number | null
  deactivatedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

function buildFakeDb() {
  const now = new Date('2026-12-01T00:00:00.000Z')
  const definitions: StoredDef[] = [
    {
      id: 1,
      slug: ARROW_PATIENT_INTAKE_SLUG,
      version: 1,
      title: 'Arrow Patient Intake',
      schema: MINIMAL_SCHEMA,
      isPhi: true,
      isAssignable: false,
      status: 'published',
      ownerOrgId: null,
      deactivatedAt: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 2,
      slug: 'stub-consulting',
      version: 1,
      title: 'Consulting Intake',
      schema: MINIMAL_SCHEMA,
      isPhi: false,
      isAssignable: true,
      status: 'published',
      ownerOrgId: null,
      deactivatedAt: null,
      createdAt: now,
      updatedAt: now,
    },
  ]

  const assignments: Array<Record<string, unknown>> = [
    {
      id: 901,
      slug: 'asgn_legacy_intake',
      ownerOrgId: 10,
      createdByUserId: 1,
      createdInOrgId: 10,
      recipientName: 'Jane Synthetic',
      recipientEmail: 'jane@example.test',
      recipientPhone: null,
      subjectPatientId: null,
      deliveryApp: 'care',
      deliveryMethod: 'email',
      verificationPolicy: 'none',
      status: 'draft',
      expiresAt: new Date('2026-12-10T00:00:00.000Z'),
      completedAt: null,
      isTest: false,
      deactivatedAt: null,
    },
  ]

  const assignmentItems: Array<Record<string, unknown>> = [
    {
      id: 701,
      workflowAssignmentId: 901,
      workflowDefinitionId: 1,
      definitionVersion: 1,
      sequence: 0,
      isRequired: true,
      prerequisiteItemId: null,
      status: 'pending',
      completedAt: null,
      workflowDefinition: definitions[0],
      workflowAssignment: assignments[0],
    },
  ]

  const grantsSaved: unknown[] = []
  const responsesSaved: unknown[] = []

  const defRepo = {
    find: vi.fn(async (opts?: { where?: Record<string, unknown> }) => {
      return definitions.filter((d) => {
        if (opts?.where?.status != null && d.status !== opts.where.status) return false
        if (opts?.where?.isAssignable != null && d.isAssignable !== opts.where.isAssignable) {
          return false
        }
        return d.deactivatedAt == null
      })
    }),
    findOne: vi.fn(
      async (opts: { where: Record<string, unknown>; order?: Record<string, string> }) => {
        let matches = definitions.filter((d) => {
          if (opts.where.slug != null && d.slug !== opts.where.slug) return false
          if (opts.where.version != null && d.version !== opts.where.version) return false
          if (opts.where.status != null && d.status !== opts.where.status) return false
          return true
        })
        if (opts.order?.version === 'DESC') {
          matches = [...matches].sort((a, b) => b.version - a.version)
        }
        return matches[0] ?? null
      },
    ),
    create: vi.fn((data: Partial<StoredDef>) => ({
      id: definitions.length + 1,
      createdAt: now,
      updatedAt: now,
      ...data,
    })),
    save: vi.fn(async (row: StoredDef) => {
      const idx = definitions.findIndex((d) => d.id === row.id)
      if (idx >= 0) definitions[idx] = row
      else definitions.push(row)
      return row
    }),
  }

  const assignmentRepo = {
    create: vi.fn((data: Record<string, unknown>) => ({ id: assignments.length + 902, ...data })),
    save: vi.fn(async (row: Record<string, unknown>) => {
      assignments.push(row)
      return row
    }),
    findOne: vi.fn(async (opts: { where: Record<string, unknown> }) => {
      return (
        assignments.find((a) => {
          if (opts.where.slug != null && a.slug !== opts.where.slug) return false
          if (opts.where.id != null && a.id !== opts.where.id) return false
          if (opts.where.ownerOrgId != null && a.ownerOrgId !== opts.where.ownerOrgId) return false
          return true
        }) ?? null
      )
    }),
  }

  const itemRepo = {
    create: vi.fn((data: Record<string, unknown>) => data),
    save: vi.fn(async (row: Record<string, unknown>) => {
      assignmentItems.push(row)
      return row
    }),
    find: vi.fn(async () => []),
    findOne: vi.fn(async (opts: { where: Record<string, unknown> }) => {
      return (
        assignmentItems.find(
          (i) =>
            i.id === opts.where.id && i.workflowAssignmentId === opts.where.workflowAssignmentId,
        ) ?? null
      )
    }),
    createQueryBuilder: vi.fn(() => ({
      innerJoinAndSelect: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      getMany: vi.fn(async () => assignmentItems),
    })),
  }

  const grantRepo = {
    find: vi.fn(async () => []),
    save: vi.fn(async (row: unknown) => {
      grantsSaved.push(row)
      return row
    }),
  }

  const responseRepo = {
    findOne: vi.fn(async () => null),
    create: vi.fn((data: unknown) => data),
    save: vi.fn(async (row: unknown) => {
      responsesSaved.push(row)
      return row
    }),
  }

  const dataSource = {
    getRepository: vi.fn((entity: unknown) => {
      if (entity === WorkflowDefinition) return defRepo
      if (entity === WorkflowAssignment) return assignmentRepo
      if (entity === WorkflowAssignmentItem) return itemRepo
      if (entity === WorkflowAccessGrant) return grantRepo
      if (entity === WorkflowResponse) return responseRepo
      // Router construction eagerly grabs repos for sibling marketing routes; return a benign stub.
      return {
        findOne: vi.fn(async () => null),
        find: vi.fn(async () => []),
      }
    }),
    transaction: vi.fn(async (fn: (manager: DataSource) => Promise<unknown>) => fn(dataSource)),
  } as unknown as DataSource

  return {
    dataSource,
    definitions,
    assignments,
    assignmentItems,
    grantsSaved,
    responsesSaved,
    assignmentRepo,
    itemRepo,
    responseRepo,
  }
}

describe('QVR-45-BH1 & BH45P-1: non-assignable intake definition blocked across staff, operator, and guest routers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('blocks staff assignment creation, item add, grant issue, and kiosk handoff with 409 and writes zero rows', async () => {
    const db = buildFakeDb()
    const ctrl = createWorkflowsController(db.dataSource)
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.get('/api/workflows/definitions', ctrl.listDefinitions)
    app.post('/api/workflows/assignments', ctrl.create)
    app.post('/api/workflows/assignments/:slug/items', ctrl.addItem)
    app.post('/api/workflows/assignments/:slug/grant', ctrl.issueGrant)
    app.post('/api/workflows/assignments/:slug/kiosk', ctrl.kiosk)

    // 1. Definitions list excludes render-only arrow-patient-intake
    const defsRes = await request(app).get('/api/workflows/definitions')
    expect(defsRes.status).toBe(200)
    expect(defsRes.body.definitions.map((d: { slug: string }) => d.slug)).toEqual([
      'stub-consulting',
    ])

    // 2. POST /assignments rejects with 409 and writes ZERO assignment or item rows
    const createRes = await request(app)
      .post('/api/workflows/assignments')
      .send({
        recipientName: 'Jane Synthetic',
        items: [{ definitionSlug: 'arrow-patient-intake', definitionVersion: 1 }],
      })
    expect(createRes.status).toBe(409)
    expect(db.assignmentRepo.save).not.toHaveBeenCalled()
    expect(db.itemRepo.save).not.toHaveBeenCalled()

    // 3. POST /assignments/:slug/items rejects with 409
    const addItemRes = await request(app)
      .post('/api/workflows/assignments/asgn_legacy_intake/items')
      .send({ definitionSlug: 'arrow-patient-intake', definitionVersion: 1 })
    expect(addItemRes.status).toBe(409)
    expect(db.itemRepo.save).not.toHaveBeenCalled()

    // 4. POST /assignments/:slug/grant rejects legacy assignment with 409
    const grantRes = await request(app)
      .post('/api/workflows/assignments/asgn_legacy_intake/grant')
      .send({ sendEmail: false })
    expect(grantRes.status).toBe(409)
    expect(db.grantsSaved).toHaveLength(0)

    // 5. POST /assignments/:slug/kiosk rejects legacy assignment with 409
    const kioskRes = await request(app).post('/api/workflows/assignments/asgn_legacy_intake/kiosk')
    expect(kioskRes.status).toBe(409)
    expect(db.grantsSaved).toHaveLength(0)
  })

  it('BH45P-1 & Blackhat (b): blocks operator test-assignment/test-response with 409 and keeps published v2 non-assignable', async () => {
    const db = buildFakeDb()
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 1,
        orgId: 1,
        effectiveOrgId: 1,
        isAdmin: true,
        orgType: PLATFORM_ORG_TYPE_CODE,
        homeIsAdmin: true,
        homeOrgType: PLATFORM_ORG_TYPE_CODE,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.use('/api/questionnaires', createQuestionnairesRouter(db.dataSource))

    // Operator test-assignment rejected with 409
    const testAssignRes = await request(app)
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: 'arrow-patient-intake', definitionVersion: 1 })
    expect(testAssignRes.status).toBe(409)

    // Operator test-response rejected with 409 and zero workflow_response rows
    const testRespRes = await request(app)
      .post('/api/questionnaires/arrow-patient-intake/1/test-response')
      .send({ answers: { full_name: 'Jane Synthetic' } })
    expect(testRespRes.status).toBe(409)
    expect(db.responsesSaved).toHaveLength(0)

    // BH45P-1: creating draft v2 + publishing v2 preserves isAssignable: false
    const draftRes = await request(app).post('/api/questionnaires').send({
      slug: 'arrow-patient-intake',
      title: 'Arrow Patient Intake v2',
      schema: MINIMAL_SCHEMA,
      isPhi: true,
    })
    expect(draftRes.status).toBe(201)
    expect(draftRes.body.version).toBe(2)
    expect(draftRes.body.isAssignable).toBe(false)

    const pubRes = await request(app)
      .post('/api/questionnaires/arrow-patient-intake/publish')
      .send({ version: 2 })
    expect(pubRes.status).toBe(200)
    expect(pubRes.body.isAssignable).toBe(false)

    // v2 still cannot be used via test-assignment or test-response
    const v2TestAssign = await request(app)
      .post('/api/questionnaires/test-assignment')
      .send({ definitionSlug: 'arrow-patient-intake', definitionVersion: 2 })
    expect(v2TestAssign.status).toBe(409)

    const v2TestResp = await request(app)
      .post('/api/questionnaires/arrow-patient-intake/2/test-response')
      .send({ answers: { full_name: 'Jane Synthetic' } })
    expect(v2TestResp.status).toBe(409)
  })

  it('blocks guest /claim (opaque 400), /packet, /items/:id, /response, and /submit (409) with zero workflow_response writes', async () => {
    const db = buildFakeDb()
    mockFindGrantByRawToken.mockResolvedValue({
      ok: true,
      grant: { id: 501, grantType: 'magic_link', useCount: 0, expiresAt: new Date('2026-12-10') },
      assignment: db.assignments[0],
    })
    mockLoadAssignmentItemsWithDefinitions.mockResolvedValue([
      { item: db.assignmentItems[0], definition: db.definitions[0], response: null },
    ])

    const app = express()
    app.use(express.json())
    app.use('/guest', createGuestRouter(db.dataSource))

    // 1. POST /guest/claim returns opaque 400 link-invalid and does NOT increment grant use
    const claimRes = await request(app).post('/guest/claim').send({ token: 'legacy_raw_token' })
    expect(claimRes.status).toBe(400)
    expect(mockTryIncrementGrantUse).not.toHaveBeenCalled()

    // 2. GET /guest/packet returns 409 Conflict
    const packetRes = await request(app).get('/guest/packet')
    expect(packetRes.status).toBe(409)

    // 3. GET /guest/items/:itemId returns 409 Conflict
    const itemRes = await request(app).get('/guest/items/701')
    expect(itemRes.status).toBe(409)

    // 4. PUT /guest/items/:itemId/response returns 409 and writes zero workflow_response rows
    const draftSaveRes = await request(app)
      .put('/guest/items/701/response')
      .send({ answers: { full_name: 'Jane Synthetic' } })
    expect(draftSaveRes.status).toBe(409)
    expect(db.responsesSaved).toHaveLength(0)

    // 5. POST /guest/items/:itemId/submit returns 409 and writes zero workflow_response rows
    const submitRes = await request(app)
      .post('/guest/items/701/submit')
      .send({ answers: { full_name: 'Jane Synthetic' } })
    expect(submitRes.status).toBe(409)
    expect(db.responsesSaved).toHaveLength(0)
  })
})
