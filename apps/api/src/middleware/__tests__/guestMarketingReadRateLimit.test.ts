import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import {
  createGuestMarketingReadRateLimitByIp,
  createGuestVerifyRateLimitByIp,
} from '../guestRateLimit'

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

function app() {
  const dataSource = rateLimitDb()
  const readLimit = createGuestMarketingReadRateLimitByIp(dataSource)
  const verifyLimit = createGuestVerifyRateLimitByIp(dataSource)
  const server = express()
  server.get('/guest/marketing/runs', readLimit, (_req, res) => {
    res.status(200).json({ ok: true })
  })
  server.get('/guest/marketing/csv', readLimit, (_req, res) => {
    res.status(200).send('patient.given_name\r\n')
  })
  server.post('/guest/marketing/verify', verifyLimit, (_req, res) => {
    res.status(200).json({ verified: true })
  })
  return server
}

describe('QVR-155-AC13 guest marketing read rate limit', () => {
  it('shares 60 reads and leaves verify available after 59', async () => {
    const server = app()
    let reads = 0
    for (let i = 0; i < 59; i += 1) {
      const path = i % 2 === 0 ? '/guest/marketing/runs' : '/guest/marketing/csv'
      await request(server).get(path).expect(200)
      reads += 1
    }
    expect(reads).toBe(59)
    const verify = await request(server).post('/guest/marketing/verify').expect(200)
    expect(verify.body).toEqual({ verified: true })
    await request(server).get('/guest/marketing/csv').expect(200)
    reads += 1
    expect(reads).toBe(60)
    const blocked = await request(server).get('/guest/marketing/runs')
    expect(reads + 1).toBe(61)
    expect(blocked.status).toBe(400)
    expect(blocked.text).toBe(INVALID)
  })

  it('keeps verify on its own 20 then blocks the 21st', async () => {
    const server = app()
    let verifies = 0
    for (let i = 0; i < 20; i += 1) {
      await request(server).post('/guest/marketing/verify').expect(200)
      verifies += 1
    }
    expect(verifies).toBe(20)
    const blocked = await request(server).post('/guest/marketing/verify')
    expect(verifies + 1).toBe(21)
    expect(blocked.status).toBe(400)
    expect(blocked.text).toBe(INVALID)
    const read = await request(server).get('/guest/marketing/csv').expect(200)
    expect(read.text).toContain('patient.given_name')
  })
})
