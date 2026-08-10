import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { createWorkflowsController } from '../workflowsController'
import { testPrincipal } from '../../__tests__/testPrincipal'
import type { WorkflowAssignment } from '../../entities/WorkflowAssignment'

function makeRes(): { res: Response; bag: { body?: unknown; status?: number } } {
  const bag: { body?: unknown; status?: number } = {}
  const res = {
    status(c: number) {
      bag.status = c
      return this
    },
    type() {
      return this
    },
    json(b: unknown) {
      bag.body = b
      return this
    },
    send(b?: unknown) {
      if (b !== undefined) {
        bag.body = b
      }
      return this
    },
  } as unknown as Response
  return { res, bag }
}

describe('workflowsController recipient contact HTTP errors', () => {
  it('create returns 400 when recipientPhone is unparseable', async () => {
    const dataSource = {
      getRepository: () => ({
        create: (row: object) => row,
        save: vi.fn(),
        findOne: vi.fn(),
      }),
    } as unknown as DataSource

    const c = createWorkflowsController(dataSource)
    const { res, bag } = makeRes()
    const req = {
      body: {
        recipientName: 'Pat Patient',
        recipientPhone: '123',
        items: [{ definitionSlug: 'test-all-types' }],
      },
      principal: testPrincipal({ userId: 1, orgId: 10 }),
    } as unknown as Request

    await c.create(req, res)

    expect(bag.status).toBe(400)
    expect(bag.body).toMatchObject({
      title: 'Invalid assignment',
      status: 400,
    })
    expect(String((bag.body as { detail?: string }).detail ?? '')).toMatch(/phone/i)
  })

  it('patch returns 400 when recipientEmail is invalid', async () => {
    const assignment = {
      id: 7,
      slug: 'asg1',
      recipientName: 'Pat',
      recipientEmail: 'ok@example.com',
      recipientPhone: null,
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
    } as unknown as WorkflowAssignment

    const dataSource = {
      getRepository: () => ({
        findOne: vi.fn().mockResolvedValue(assignment),
        save: vi.fn(async (row: WorkflowAssignment) => row),
      }),
    } as unknown as DataSource

    const c = createWorkflowsController(dataSource)
    const { res, bag } = makeRes()
    const req = {
      params: { slug: 'asg1' },
      body: { recipientEmail: 'not-an-email' },
      principal: testPrincipal({ userId: 1, orgId: 10 }),
    } as unknown as Request

    await c.patch(req, res)

    expect(bag.status).toBe(400)
    expect(bag.body).toMatchObject({
      title: 'Invalid assignment',
      status: 400,
    })
    expect(String((bag.body as { detail?: string }).detail ?? '')).toMatch(/email/i)
  })
})
