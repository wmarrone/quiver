import express from 'express'
import request from 'supertest'
import type { DataSource, FindManyOptions, ObjectLiteral } from 'typeorm'
import { FindOperator } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { CdrPatient } from '../../entities/CdrPatient'
import { MarketingSupportList } from '../../entities/MarketingSupportList'
import { MarketingSupportListDelivery } from '../../entities/MarketingSupportListDelivery'
import { MarketingSupportListDownloadGrant } from '../../entities/MarketingSupportListDownloadGrant'
import { MarketingSupportListMembership } from '../../entities/MarketingSupportListMembership'
import { MarketingSupportListRun } from '../../entities/MarketingSupportListRun'
import type { EncryptedFieldService } from '../../services/crypto/EncryptedFieldService'
import type * as ResolveEffectiveFeaturesModule from '../../services/featureAccess/resolveEffectiveFeatures'
import { testPrincipal } from '../../__tests__/testPrincipal'
import { createMarketingRouter } from '../marketing'

const mockResolve = vi.hoisted(() => vi.fn())

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', async () => {
  const actual = await vi.importActual<typeof ResolveEffectiveFeaturesModule>(
    '../../services/featureAccess/resolveEffectiveFeatures',
  )
  return {
    ...actual,
    resolveEffectiveFeatures: (...args: unknown[]) => mockResolve(...args),
  }
})

type Row = Record<string, unknown>

const encrypted = {
  encrypt: async (plain: string) => plain,
  decrypt: async (cipher: string) => cipher,
} as unknown as EncryptedFieldService

function matchesClause(expected: unknown, actual: unknown): boolean {
  if (expected instanceof FindOperator) {
    if (expected.type === 'isNull') return actual == null
    throw new Error(`Unexpected find operator: ${expected.type}`)
  }
  return actual === expected
}

function matchesWhere(row: Row, where: ObjectLiteral | undefined): boolean {
  if (where == null) return true
  return Object.entries(where).every(([key, expected]) => matchesClause(expected, row[key]))
}

function applyFind(rows: Row[], options?: FindManyOptions<ObjectLiteral>): Row[] {
  const where = options?.where
  if (Array.isArray(where)) throw new Error('Unexpected find where array')
  return rows.filter((row) => matchesWhere(row, where as ObjectLiteral | undefined))
}

/**
 * First save assigns an id and stores a copy. Later saves of that id update the
 * stored row. Returning a distinct object means `finishedAt`, which the service
 * sets on the in-memory run before the second save, is visible in the table only
 * because the second save wrote it back.
 */
function saveRow(rows: Row[], row: Row, nextId: { value: number }): Row {
  if (typeof row.id !== 'number') {
    nextId.value += 1
    row.id = nextId.value
  }
  const existing = rows.find((item) => item.id === row.id)
  if (existing == null) {
    rows.push({ ...row })
    return { ...row }
  }
  Object.assign(existing, row)
  return { ...existing }
}

function memoryDb(seed: { lists: Row[]; memberships: Row[]; runs: Row[] }) {
  const nextId = { value: 100 }
  const tables = new Map<unknown, Row[]>([
    [MarketingSupportList, seed.lists],
    [MarketingSupportListMembership, seed.memberships],
    [MarketingSupportListRun, seed.runs],
    [MarketingSupportListDelivery, []],
    [MarketingSupportListDownloadGrant, []],
    [CdrPatient, []],
  ])
  const repo = (entity: unknown) => {
    const rows = tables.get(entity)
    if (rows == null) {
      const name = typeof entity === 'function' ? entity.name : String(entity)
      throw new Error(`Unexpected repository: ${name}`)
    }
    return {
      find: async (options?: FindManyOptions<ObjectLiteral>) => applyFind(rows, options),
      findOne: async (options?: FindManyOptions<ObjectLiteral>) =>
        applyFind(rows, options)[0] ?? null,
      count: async (options?: FindManyOptions<ObjectLiteral>) => applyFind(rows, options).length,
      create: (row: Row) => ({ ...row }),
      save: async (row: Row) => saveRow(rows, row, nextId),
      createQueryBuilder: () => {
        if (entity !== CdrPatient) {
          const name = typeof entity === 'function' ? entity.name : String(entity)
          throw new Error(`Unexpected query builder: ${name}`)
        }
        return {
          where() {
            return this
          },
          andWhere() {
            return this
          },
          orderBy() {
            return this
          },
          take() {
            return this
          },
          async getCount() {
            return 0
          },
          async getMany() {
            return []
          },
        }
      },
    }
  }
  const dataSource = {
    getRepository: repo,
    transaction: async (fn: (manager: { getRepository: typeof repo }) => Promise<unknown>) =>
      fn({ getRepository: repo }),
  } as unknown as DataSource
  return { dataSource, tables }
}

function listRow(id: number, slug: string, name: string): Row {
  return {
    id,
    slug,
    orgId: 7,
    name,
    status: 'active',
    streamDedupe: false,
    criteriaJson: { version: 1, all: [] },
    columnSelectionJson: ['patient.given_name'],
    deactivatedAt: null,
  }
}

describe('POST /api/marketing/support-lists/:slug/run', () => {
  it('QVR-120-AC5 and Bob F2 create one finished run for list A and leave list B unchanged', async () => {
    mockResolve.mockResolvedValue({
      features: ['marketing.support_lists'],
      decisions: { 'marketing.support_lists': { granted: true, visible: true } },
    })
    const bRun: Row = {
      id: 3,
      slug: 'runb000000000000000000',
      orgId: 7,
      listId: 2,
      startedAt: new Date('2026-01-01T00:00:00.000Z'),
      finishedAt: new Date('2026-01-01T00:01:00.000Z'),
      actorUserId: 3,
      evaluationAt: new Date('2026-01-01T00:00:00.000Z'),
      matchCount: 2,
      newHitCount: 2,
      status: 'completed',
      errorCode: null,
    }
    const bMembership: Row = {
      id: 9,
      slug: 'memberb00000000000000',
      orgId: 7,
      listId: 2,
      patientId: 4,
      triggerKey: 'visit:4',
      deactivatedAt: null,
      activatedAt: null,
    }
    const { dataSource, tables } = memoryDb({
      lists: [listRow(2, 'listb', 'List B'), listRow(1, 'lista', 'List A')],
      memberships: [bMembership],
      runs: [bRun],
    })
    const memberships = tables.get(MarketingSupportListMembership) ?? []
    const runs = tables.get(MarketingSupportListRun) ?? []
    const membershipBefore = structuredClone(memberships)
    const bRunBefore = structuredClone(runs.filter((row) => row.listId === 2))

    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 3,
        orgId: 7,
        effectiveOrgId: 7,
        canAccessPhi: true,
      })
      req.audit = { log: async () => undefined } as never
      next()
    })
    app.use('/api/marketing', createMarketingRouter(dataSource, encrypted))

    const res = await request(app).post('/api/marketing/support-lists/lista/run').send({})

    expect(res.status).toBe(201)
    const aRuns = runs.filter((row) => row.listId === 1)
    const bRuns = runs.filter((row) => row.listId === 2)
    expect(aRuns).toHaveLength(1)
    expect(aRuns[0]?.orgId).toBe(7)
    expect(aRuns[0]?.finishedAt).toBeInstanceOf(Date)
    expect(aRuns[0]?.matchCount).toBe(0)
    expect(res.body.run.slug).toBe(aRuns[0]?.slug)
    expect(bRuns).toEqual(bRunBefore)
    expect(memberships).toEqual(membershipBefore)
  })
})
