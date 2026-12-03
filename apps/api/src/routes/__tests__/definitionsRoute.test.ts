import { definitionsListResponseSchema } from '@quiver/types'
import type { Request, Response } from 'express'
import { describe, expect, it } from 'vitest'
import { createDefinitionsController } from '../../controllers/definitionsController'

describe('GET /api/definitions controller', () => {
  it('returns valid definitionsListResponseSchema with source provenance on known rules', () => {
    let statusCode = 0
    let payload: unknown

    const res = {
      status(code: number) {
        statusCode = code
        return this
      },
      json(body: unknown) {
        payload = body
        return this
      },
    } as unknown as Response

    createDefinitionsController().list({} as Request, res, () => {})

    expect(statusCode).toBe(200)
    const parsed = definitionsListResponseSchema.parse(payload)
    const countable = parsed.items.find((item) => item.id === 'rule.countable-invoice')
    expect(countable).toBeDefined()
    expect(countable?.sources).toEqual([
      expect.objectContaining({
        origin: 'suno',
        channel: 'nightly-csv',
        area: 'Sales → Invoice',
        feedKind: 'sale',
        csvColumns: ['status', 'sale_discarded_at'],
      }),
    ])
  })
})
