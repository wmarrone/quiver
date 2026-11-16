import express from 'express'
import session from 'express-session'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import { getGuestSessionCookieName } from '../../config/env'
import { createGuestRouter } from '../guest'

const SLUG = 'grantslugaaaaaaaaaaaaaa'
const INVALID =
  '{"type":"/problems/guest-link-invalid","title":"Link unavailable","status":400,"detail":"This link is invalid, expired, or no longer available."}'

function rateLimitDb(): DataSource {
  const hits = new Map<string, { hits: number; expiresAt: Date }>()
  return {
    query: async (sql: string, params: unknown[] = []) => {
      if (!sql.includes('INSERT INTO `rate_limit_hit`')) return undefined
      const key = String(params[0])
      const expiresAt = params[1] instanceof Date ? params[1] : new Date(String(params[1]))
      const now = new Date()
      const existing = hits.get(key)
      if (existing == null || existing.expiresAt <= now) {
        hits.set(key, { hits: 1, expiresAt })
        return undefined
      }
      existing.hits += 1
      return undefined
    },
    getRepository: () => ({
      findOne: async (options?: { where?: { limitKey?: string } }) => {
        const key = options?.where?.limitKey
        if (key == null) return null
        const row = hits.get(key)
        if (row == null) return null
        return { limitKey: key, hits: row.hits, expiresAt: row.expiresAt }
      },
    }),
  } as unknown as DataSource
}

function app(): express.Express {
  const server = express()
  server.use(
    session({
      name: getGuestSessionCookieName(),
      secret: 'test-secret-test-secret',
      resave: false,
      saveUninitialized: false,
    }),
  )
  server.use('/guest', createGuestRouter(rateLimitDb()))
  return server
}

describe('QVR-155 guest marketing routes share one read bucket', () => {
  it('GET /guest/marketing/runs and the CSV route share the 60/min read bucket', async () => {
    const server = app()
    for (let i = 0; i < 30; i += 1) {
      await request(server).get('/guest/marketing/runs').query({ grantSlug: SLUG }).expect(401)
      await request(server).get('/guest/marketing/csv').query({ grantSlug: SLUG }).expect(401)
    }
    const blocked = await request(server).get('/guest/marketing/csv').query({ grantSlug: SLUG })
    expect(blocked.status).toBe(400)
    expect(blocked.headers['content-type']).toContain('application/problem+json')
    expect(blocked.text).toBe(INVALID)
  })
})
