import type { DataSource } from 'typeorm'
import { describe, expect, it } from 'vitest'
import {
  DEACTIVATE_TOKEN_TTL_MS,
  MemoryDeactivateToken,
  TypeOrmDeactivateToken,
  classifyDeactivateClaim,
  deactivateTokenKey,
  updatedAtIsoFromDb,
  type DeactivateClaimInput,
  type DeactivateIssueInput,
} from '../assistantDeactivateToken'

const UPDATED = '2026-11-05T12:00:00.000Z'

const issueInput: DeactivateIssueInput = {
  userId: 7,
  grantId: 3,
  resource: 'equipment',
  slug: 'ab12',
  recordUpdatedAt: UPDATED,
  actingOrgId: 3,
}

function claimInput(
  token: string,
  patch: Partial<DeactivateClaimInput> = {},
): DeactivateClaimInput {
  return {
    userId: 7,
    grantId: 3,
    token,
    resource: 'equipment',
    slug: 'ab12',
    actingOrgId: 3,
    ...patch,
  }
}

describe('classifyDeactivateClaim', () => {
  const now = new Date('2026-11-05T12:00:00.000Z')
  const row = {
    userId: 7,
    grantId: 3,
    resource: 'equipment',
    slug: 'ab12',
    recordUpdatedAt: UPDATED,
    expiresAt: new Date(now.getTime() + DEACTIVATE_TOKEN_TTL_MS),
    claimedAt: null,
  }

  it('names missing, expired, mismatch, reused, drift, and claimed', () => {
    const input = claimInput('aa')
    expect(classifyDeactivateClaim(null, input, now, UPDATED).kind).toBe('missing')
    expect(classifyDeactivateClaim({ ...row, expiresAt: now }, input, now, UPDATED).kind).toBe(
      'expired',
    )
    expect(
      classifyDeactivateClaim(row, claimInput('aa', { slug: 'other' }), now, UPDATED).kind,
    ).toBe('mismatch')
    expect(classifyDeactivateClaim({ ...row, claimedAt: now }, input, now, UPDATED).kind).toBe(
      'reused',
    )
    expect(classifyDeactivateClaim(row, input, now, null)).toEqual({ kind: 'drift', spend: true })
    expect(classifyDeactivateClaim(row, input, now, UPDATED)).toEqual({
      kind: 'claimed',
      spend: true,
    })
  })
})

describe('updatedAtIsoFromDb', () => {
  it('formats a Date and a UTC datetime string', () => {
    expect(updatedAtIsoFromDb(new Date(UPDATED))).toBe(UPDATED)
    expect(updatedAtIsoFromDb('2026-11-05 12:00:00.000')).toBe(UPDATED)
    expect(updatedAtIsoFromDb(null)).toBeNull()
    expect(updatedAtIsoFromDb('')).toBeNull()
    expect(updatedAtIsoFromDb(1)).toBeNull()
    expect(updatedAtIsoFromDb('not-a-date')).toBeNull()
  })
})

describe('MemoryDeactivateToken', () => {
  it('refuses a missing or non-positive grant and writes no row', async () => {
    const now = new Date('2026-11-05T12:00:00.000Z')
    const store = new MemoryDeactivateToken(() => now, { updatedAtIso: async () => UPDATED })
    await expect(store.issue({ ...issueInput, grantId: 0 })).resolves.toEqual({
      kind: 'invalid_grant',
    })
    await expect(store.issue({ ...issueInput, grantId: -1 })).resolves.toEqual({
      kind: 'invalid_grant',
    })
    await expect(store.issue({ ...issueInput, grantId: 1.5 })).resolves.toEqual({
      kind: 'invalid_grant',
    })
    await expect(store.claim(claimInput('ab'.repeat(32), { grantId: 0 }))).resolves.toEqual({
      kind: 'invalid_grant',
    })
    const issued = await store.issue(issueInput)
    expect(issued.kind).toBe('issued')
  })

  it('returns missing, expired, reused, mismatched, and drift', async () => {
    let now = new Date('2026-11-05T12:00:00.000Z')
    let live: string | null = UPDATED
    const store = new MemoryDeactivateToken(() => now, { updatedAtIso: async () => live })
    const issued = await store.issue(issueInput)
    if (issued.kind !== 'issued') throw new Error('expected a token')
    const token = issued.token
    expect(token).toMatch(/^[a-f0-9]{64}$/)

    await expect(store.claim(claimInput('b'.repeat(64)))).resolves.toEqual({ kind: 'missing' })

    await expect(store.claim(claimInput(token, { userId: 8 }))).resolves.toEqual({
      kind: 'mismatch',
    })
    await expect(store.claim(claimInput(token, { grantId: 9 }))).resolves.toEqual({
      kind: 'mismatch',
    })
    await expect(store.claim(claimInput(token, { resource: 'vendor' }))).resolves.toEqual({
      kind: 'mismatch',
    })
    await expect(store.claim(claimInput(token, { slug: 'zz' }))).resolves.toEqual({
      kind: 'mismatch',
    })

    live = '2026-11-05T12:00:01.000Z'
    await expect(store.claim(claimInput(token))).resolves.toEqual({ kind: 'drift' })
    await expect(store.claim(claimInput(token))).resolves.toEqual({ kind: 'reused' })

    const fresh = await store.issue(issueInput)
    if (fresh.kind !== 'issued') throw new Error('expected a token')
    now = new Date(now.getTime() + DEACTIVATE_TOKEN_TTL_MS)
    await expect(store.claim(claimInput(fresh.token))).resolves.toEqual({ kind: 'expired' })
  })

  it('finds a token only under the org that issued it', async () => {
    const now = new Date('2026-11-05T12:00:00.000Z')
    const store = new MemoryDeactivateToken(() => now, { updatedAtIso: async () => UPDATED })
    const issued = await store.issue(issueInput)
    if (issued.kind !== 'issued') throw new Error('expected a token')
    expect(deactivateTokenKey(issued.token, 3)).not.toBe(deactivateTokenKey(issued.token, 9))
    await expect(store.claim(claimInput(issued.token, { actingOrgId: 9 }))).resolves.toEqual({
      kind: 'missing',
    })
    await expect(store.claim(claimInput(issued.token))).resolves.toEqual({ kind: 'claimed' })
  })

  it('lets exactly one of two concurrent claims succeed', async () => {
    const now = new Date('2026-11-05T12:00:00.000Z')
    const store = new MemoryDeactivateToken(() => now, { updatedAtIso: async () => UPDATED })
    const issued = await store.issue(issueInput)
    if (issued.kind !== 'issued') throw new Error('expected a token')
    const [first, second] = await Promise.all([
      store.claim(claimInput(issued.token)),
      store.claim(claimInput(issued.token)),
    ])
    expect([first.kind, second.kind].sort()).toEqual(['claimed', 'reused'])
  })

  it("drops that user's expired rows on the next issue and keeps a live one", async () => {
    let now = new Date('2026-11-05T12:00:00.000Z')
    const store = new MemoryDeactivateToken(() => now, { updatedAtIso: async () => UPDATED })
    const old = await store.issue(issueInput)
    if (old.kind !== 'issued') throw new Error('expected a token')
    now = new Date(now.getTime() + DEACTIVATE_TOKEN_TTL_MS + 1)
    const next = await store.issue({ ...issueInput, slug: 'cd34' })
    if (next.kind !== 'issued') throw new Error('expected a token')
    await expect(store.claim(claimInput(old.token))).resolves.toEqual({ kind: 'missing' })
    await expect(store.claim(claimInput(next.token, { slug: 'cd34' }))).resolves.toEqual({
      kind: 'claimed',
    })
  })
})

describe('TypeOrmDeactivateToken', () => {
  it('issues with a prune delete and claims with FOR UPDATE, spending on drift', async () => {
    const calls: string[] = []
    const manager = {
      async query(sql: string) {
        const verb = sql.trim().split(/\s+/)[0]!
        calls.push(sql.includes('FOR UPDATE') ? 'LOCK' : verb)
        if (verb === 'SELECT' && sql.includes('assistant_deactivate_token')) {
          return [
            {
              userId: 7,
              grantId: 3,
              resource: 'equipment',
              slug: 'ab12',
              recordUpdatedAt: UPDATED,
              expiresAt: new Date('2026-11-05T12:05:00.000Z'),
              claimedAt: null,
            },
          ]
        }
        if (verb === 'SELECT') return [{ updatedAt: new Date('2026-11-05T12:00:01.000Z') }]
        return undefined
      },
    }
    const dataSource = {
      transaction: async (run: (m: typeof manager) => Promise<unknown>) => run(manager),
    } as unknown as DataSource
    const now = new Date('2026-11-05T12:00:00.000Z')
    const store = new TypeOrmDeactivateToken(dataSource, () => now)
    const issued = await store.issue(issueInput)
    expect(issued.kind).toBe('issued')
    if (issued.kind !== 'issued') return
    await expect(store.claim(claimInput(issued.token))).resolves.toEqual({ kind: 'drift' })
    expect(calls[0]).toBe('DELETE')
    expect(calls[1]).toBe('INSERT')
    expect(calls).toContain('LOCK')
    expect(calls).toContain('UPDATE')
  })

  it('reads document.updated_at for a document token', async () => {
    const sqls: string[] = []
    const manager = {
      async query(sql: string) {
        sqls.push(sql)
        if (sql.includes('assistant_deactivate_token') && sql.includes('SELECT')) {
          return [
            {
              userId: 7,
              grantId: 3,
              resource: 'document',
              slug: 'ab12',
              recordUpdatedAt: UPDATED,
              expiresAt: new Date('2026-11-05T12:05:00.000Z'),
              claimedAt: null,
            },
          ]
        }
        if (sql.includes('SELECT')) return [{ updatedAt: new Date(UPDATED) }]
        return undefined
      },
    }
    const dataSource = {
      transaction: async (run: (m: typeof manager) => Promise<unknown>) => run(manager),
    } as unknown as DataSource
    const store = new TypeOrmDeactivateToken(dataSource, () => new Date(UPDATED))
    const issued = await store.issue({ ...issueInput, resource: 'document' })
    if (issued.kind !== 'issued') throw new Error('expected a token')
    await expect(store.claim(claimInput(issued.token, { resource: 'document' }))).resolves.toEqual({
      kind: 'claimed',
    })
    expect(sqls.some((sql) => sql.includes('FROM `document`'))).toBe(true)
  })

  it('does not update the row when the token is missing', async () => {
    const calls: string[] = []
    const manager = {
      async query(sql: string) {
        calls.push(sql.trim().split(/\s+/)[0]!)
        return []
      },
    }
    const dataSource = {
      transaction: async (run: (m: typeof manager) => Promise<unknown>) => run(manager),
    } as unknown as DataSource
    const store = new TypeOrmDeactivateToken(dataSource)
    await expect(store.claim(claimInput('c'.repeat(64)))).resolves.toEqual({ kind: 'missing' })
    expect(calls).toEqual(['SELECT'])
    await expect(store.issue({ ...issueInput, grantId: 0 })).resolves.toEqual({
      kind: 'invalid_grant',
    })
    expect(calls).toEqual(['SELECT'])
  })
})
