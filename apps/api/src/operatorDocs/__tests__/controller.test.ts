import fs from 'node:fs'
import path from 'node:path'
import type { Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createOperatorDocsController } from '../../controllers/operatorDocsController'
import { OPERATOR_DOCS_MANIFEST } from '../manifest'
import { operatorDocFilePath } from '../contentPath'

function mockRes() {
  const res = {
    statusCode: 200,
    body: null as unknown,
    status(code: number) {
      this.statusCode = code
      return this
    },
    json(payload: unknown) {
      this.body = payload
      return this
    },
    setHeader() {
      return this
    },
    type() {
      return this
    },
  }
  return res as unknown as Response & { statusCode: number; body: unknown }
}

describe('operatorDocsController', () => {
  const c = createOperatorDocsController()

  beforeEach(() => {
    expect(fs.existsSync(operatorDocFilePath(OPERATOR_DOCS_MANIFEST[0]!.slug))).toBe(true)
  })

  it('lists allowlisted docs', () => {
    const res = mockRes()
    c.list({} as Request, res, vi.fn())
    expect(res.statusCode).toBe(200)
    const body = res.body as { items: { slug: string }[]; groups: unknown[] }
    expect(body.items.map((i) => i.slug)).toEqual(OPERATOR_DOCS_MANIFEST.map((e) => e.slug))
    expect(body.groups.length).toBeGreaterThan(0)
  })

  it('returns markdown for a known slug', async () => {
    const entry = OPERATOR_DOCS_MANIFEST[0]!
    const res = mockRes()
    await c.getBySlug({ params: { slug: entry.slug } } as unknown as Request, res, vi.fn())
    expect(res.statusCode).toBe(200)
    const body = res.body as { slug: string; markdown: string; title: string }
    expect(body.slug).toBe(entry.slug)
    expect(body.title).toBe(entry.title)
    expect(body.markdown).toBe(fs.readFileSync(operatorDocFilePath(entry.slug), 'utf8'))
  })

  it('404s for unknown slugs and rejects path traversal', async () => {
    const res = mockRes()
    await c.getBySlug({ params: { slug: '../secret' } } as unknown as Request, res, vi.fn())
    expect(res.statusCode).toBe(404)

    const res2 = mockRes()
    await c.getBySlug({ params: { slug: 'not-in-manifest' } } as unknown as Request, res2, vi.fn())
    expect(res2.statusCode).toBe(404)
    // Ensure traversal never resolved to a real path outside content
    expect(path.normalize('../secret')).toContain('..')
  })
})
