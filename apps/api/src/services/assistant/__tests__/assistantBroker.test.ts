import { afterEach, describe, expect, it, vi } from 'vitest'
import { AssistantGrantService } from '../AssistantGrantService'
import { AssistantOAuthTransactionService } from '../AssistantOAuthTransactionService'
import { pkceS256Challenge, sha256Hex } from '../assistantCrypto'
import { MemoryAssistantUnitOfWork } from '../memoryAssistantStore'
import { accessTokenBinding } from '../AssistantGrantService'

class MapCipher {
  readonly plain = new Map<string, string>()
  async encrypt(purpose: string, subject: string, plaintext: string): Promise<string> {
    const key = `${purpose}|${subject}`
    this.plain.set(key, plaintext)
    return `v1:${key}`
  }
  async decrypt(purpose: string, subject: string, ciphertext: string): Promise<string> {
    if (ciphertext !== `v1:${purpose}|${subject}`) throw new Error('ciphertext mismatch')
    const value = this.plain.get(`${purpose}|${subject}`)
    if (value == null) throw new Error('missing plaintext')
    return value
  }
}

function harness(now = new Date('2026-01-01T00:00:00.000Z')) {
  let clock = now
  const uow = new MemoryAssistantUnitOfWork()
  const cipher = new MapCipher()
  const revoked: string[] = []
  let failRevoke = false
  const audits: Array<{ action: string; details: Record<string, unknown> }> = []
  const grants = new AssistantGrantService(
    uow,
    cipher,
    async (token) => {
      if (failRevoke) throw new Error('cognito down')
      revoked.push(token)
    },
    async (event) => {
      audits.push({ action: event.action, details: event.details })
    },
    () => clock,
  )
  const txs = new AssistantOAuthTransactionService(
    uow,
    grants,
    cipher,
    async (token) => {
      if (failRevoke) throw new Error('cognito down')
      revoked.push(token)
    },
    () => clock,
    async () => 9,
  )
  return {
    uow,
    cipher,
    grants,
    txs,
    revoked,
    audits,
    setNow(next: Date) {
      clock = next
    },
    failRevokes() {
      failRevoke = true
    },
  }
}

const CLIENT = 'assistant-client'

async function connectorReady(env = harness()) {
  const verifier = 'connector-verifier-0123456789abcd'
  const inserted = await env.txs.insertConnector({
    redirectUri: 'https://connector.example/cb',
    connectorState: 'cstate',
    codeChallenge: pkceS256Challenge(verifier),
  })
  const bound = await env.txs.bindCallback({
    state: inserted.cognitoState,
    cognitoRefresh: 'cog-refresh',
    cognitoUsername: 'cognito-user',
    cognitoOriginJti: 'origin-1',
    userId: 7,
    nonce: inserted.nonce,
  })
  if (bound == null) throw new Error('bind failed')
  return { env, verifier, inserted, bound }
}

describe('AssistantGrantService', () => {
  it('installs, peeks, rotates, and keeps the absolute expiry', async () => {
    const env = harness()
    const installed = await env.grants.installOn(env.uow.grants, {
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'cognito-user',
      cognitoRefresh: 'cog-refresh',
      cognitoOriginJti: 'origin-1',
      issueOpaque: true,
    })
    expect(installed.opaqueRefresh).toEqual(expect.any(String))
    expect(installed.replaced).toBe(false)
    expect(env.audits).toEqual([
      expect.objectContaining({
        action: 'assistant.connect',
        details: expect.objectContaining({ grantSlug: installed.grant.slug }),
      }),
    ])
    expect(await env.grants.peekCognitoRefresh(7, CLIENT)).toBe('cog-refresh')
    const absolute = installed.grant.connectorRefreshExpiresAt
    const rotated = await env.grants.rotate(installed.opaqueRefresh!, 3)
    expect(rotated.ok).toBe(true)
    if (!rotated.ok) return
    expect(rotated.grant.connectorRefreshExpiresAt).toEqual(absolute)
    expect(rotated.grant.refreshGeneration).toBe(1)
    const again = await env.grants.rotate(installed.opaqueRefresh!, 3)
    expect(again).toMatchObject({ ok: false, error: 'invalid_grant', revoked: true })
    expect(env.revoked).toContain('cog-refresh')
    expect(env.audits.filter((row) => row.action === 'assistant.disconnect')).toHaveLength(1)
    expect(env.audits.at(-1)?.details).toMatchObject({ reason: 'refresh_reuse' })
  })

  it('treats a concurrent refresh loser as reuse and revokes the grant', async () => {
    const env = harness()
    const installed = await env.grants.installOn(env.uow.grants, {
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'cognito-user',
      cognitoRefresh: 'cog-refresh',
      cognitoOriginJti: 'origin-1',
      issueOpaque: true,
    })
    const [a, b] = await Promise.all([
      env.grants.rotate(installed.opaqueRefresh!, 3),
      env.grants.rotate(installed.opaqueRefresh!, 3),
    ])
    const wins = [a, b].filter((row) => row.ok)
    const losses = [a, b].filter((row) => !row.ok)
    expect(wins).toHaveLength(1)
    expect(losses).toEqual([expect.objectContaining({ revoked: true })])
    const grant = await env.grants.findForUser(7, CLIENT)
    expect(grant?.status).toBe('revoked')
  })

  it('rejects an idle opaque refresh without revoking the grant', async () => {
    const env = harness()
    const installed = await env.grants.installOn(env.uow.grants, {
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'cognito-user',
      cognitoRefresh: 'cog-refresh',
      cognitoOriginJti: null,
      issueOpaque: true,
    })
    env.setNow(new Date('2026-01-16T00:00:00.000Z'))
    const rotated = await env.grants.rotate(installed.opaqueRefresh!, 3)
    expect(rotated).toEqual({ ok: false, error: 'invalid_grant', revoked: false })
    expect((await env.grants.findForUser(7, CLIENT))?.status).toBe('active')
    expect(env.revoked).toEqual([])
  })

  it('does not issue an opaque refresh for a settings grant and retries Cognito on a second disconnect', async () => {
    const env = harness()
    const installed = await env.grants.installOn(env.uow.grants, {
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'cognito-user',
      cognitoRefresh: 'cog-refresh',
      cognitoOriginJti: 'origin-1',
      issueOpaque: false,
    })
    expect(installed.opaqueRefresh).toBeNull()
    expect(installed.grant.connectorRefreshHash).toBeNull()
    await env.grants.disconnect(7, CLIENT, 3)
    await env.grants.disconnect(7, CLIENT, 3)
    await env.grants.disconnect(99, CLIENT, 3)
    expect(env.audits.filter((row) => row.action === 'assistant.disconnect')).toHaveLength(1)
    expect(env.revoked).toEqual(['cog-refresh'])
  })

  it('keeps ciphertext and logs when Cognito revoke fails', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const env = harness()
    env.failRevokes()
    const installed = await env.grants.installOn(env.uow.grants, {
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'cognito-user',
      cognitoRefresh: 'cog-refresh',
      cognitoOriginJti: 'origin-1',
      issueOpaque: true,
    })
    const result = await env.grants.revokeRow(installed.grant, 3, 'disconnect')
    expect(result).toBe('failed')
    await env.grants.disconnect(7, CLIENT, 3)
    const stored = await env.grants.findForUser(7, CLIENT)
    expect(stored?.cognitoRefreshCiphertext).not.toBeNull()
    expect(env.audits.filter((row) => row.action === 'assistant.disconnect')).toHaveLength(1)
    expect(info).toHaveBeenCalledWith(expect.stringContaining('assistant_cognito_revoke_pending'))
    info.mockRestore()
  })

  it('classifies current, previous, and unknown tokens and replaces an active grant', async () => {
    const env = harness()
    const first = await env.grants.installOn(env.uow.grants, {
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'cognito-user',
      cognitoRefresh: 'cog-1',
      cognitoOriginJti: 'origin-1',
      issueOpaque: true,
    })
    const second = await env.grants.installOn(env.uow.grants, {
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'cognito-user',
      cognitoRefresh: 'cog-2',
      cognitoOriginJti: 'origin-2',
      issueOpaque: true,
    })
    expect(second.replaced).toBe(true)
    expect(second.grant.generation).toBe(2)
    expect(second.grant.previousConnectorRefreshHash).toBe(sha256Hex(first.opaqueRefresh!))
    expect(env.audits.at(-1)?.details).toMatchObject({ replaced: true })
    expect((await env.grants.classifyPresented(second.opaqueRefresh!)).kind).toBe('active')
    expect((await env.grants.classifyPresented(first.opaqueRefresh!)).kind).toBe('previous')
    expect((await env.grants.classifyPresented('nope')).kind).toBe('unknown')
    await env.grants.disconnect(7, CLIENT, 3)
    expect((await env.grants.classifyPresented(second.opaqueRefresh!)).kind).toBe('revoked')
    const reused = await env.grants.rotate(second.opaqueRefresh!, 3)
    expect(reused).toMatchObject({ ok: false, revoked: false })
  })

  it('pulls the connector refresh once and notes a rotated Cognito refresh', async () => {
    const env = harness()
    const installed = await env.grants.installOn(env.uow.grants, {
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'cognito-user',
      cognitoRefresh: 'cog-1',
      cognitoOriginJti: 'origin-1',
      issueOpaque: true,
    })
    const taken = await env.grants.takeConnectorRefresh(7, CLIENT)
    expect(taken).toBe(installed.opaqueRefresh)
    expect(await env.grants.takeConnectorRefresh(7, CLIENT)).toBeNull()
    const row = await env.grants.findForUser(7, CLIENT)
    if (row == null) throw new Error('missing grant')
    await env.grants.noteRotatedCognitoRefresh(row, 'cog-1')
    await env.grants.noteRotatedCognitoRefresh(row, 'cog-2')
    expect(await env.grants.readCognitoRefresh(row)).toBe('cog-2')
    const updated = await env.grants.findForUser(7, CLIENT)
    if (updated == null) throw new Error('missing updated')
    expect(await env.grants.readCognitoRefresh(updated)).toBe('cog-2')
    expect(await env.grants.peekCognitoRefresh(8, CLIENT)).toBeNull()
    expect(
      await env.grants.readCognitoRefresh({ ...updated, cognitoRefreshCiphertext: null }),
    ).toBeNull()
    await env.grants.noteRotatedCognitoRefresh(
      { ...updated, cognitoRefreshCiphertext: null },
      'cog-3',
    )
    const unknown = await env.grants.rotate('not-a-token', 3)
    expect(unknown).toEqual({ ok: false, error: 'invalid_grant', revoked: false })
    const originalFind = env.uow.grants.findById.bind(env.uow.grants)
    env.uow.grants.findById = async () => null
    const missing = await env.grants.rotate(
      (await env.grants.classifyPresented(installed.opaqueRefresh!)).kind === 'active'
        ? installed.opaqueRefresh!
        : (updated.connectorRefreshHash ?? ''),
      3,
    )
    expect(missing.ok).toBe(false)
    env.uow.grants.findById = originalFind
  })

  it('binds access tokens on origin_jti and falls back to iat', () => {
    const connectedAt = new Date('2026-01-01T00:00:00.000Z')
    const grant = {
      status: 'active' as const,
      cognitoOriginJti: 'origin-1',
      connectedAt,
    }
    expect(accessTokenBinding(grant as never, { originJti: 'origin-1', iat: 0 })).toBe('ok')
    expect(accessTokenBinding(grant as never, { originJti: 'other', iat: 9_999_999_999 })).toBe(
      'stale_token',
    )
    expect(
      accessTokenBinding({ ...grant, status: 'revoked' } as never, {
        originJti: 'origin-1',
        iat: 1,
      }),
    ).toBe('grant_revoked')
    const unbound = { ...grant, cognitoOriginJti: null }
    expect(accessTokenBinding(unbound as never, { originJti: null, iat: null })).toBe('stale_token')
    expect(
      accessTokenBinding(unbound as never, {
        originJti: null,
        iat: Math.floor(connectedAt.getTime() / 1000),
      }),
    ).toBe('ok')
    expect(accessTokenBinding(unbound as never, { originJti: null, iat: 1 })).toBe('stale_token')
  })
})

describe('AssistantOAuthTransactionService', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('approves a connector in one unit of work and clears the pending refresh', async () => {
    const { env, verifier, bound } = await connectorReady()
    let sawGrantDuringUpdate = false
    const original = env.uow.txs.update.bind(env.uow.txs)
    env.uow.txs.update = async (row) => {
      const grant = await env.grants.findForUser(7, CLIENT)
      sawGrantDuringUpdate = grant != null
      await original(row)
    }
    const approved = await env.txs.approve({
      slug: bound.row.slug,
      csrfToken: bound.csrfToken,
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: '',
      cognitoRefresh: '',
      cognitoOriginJti: null,
      issueOpaque: false,
    })
    if (typeof approved === 'string') throw new Error(approved)
    expect(sawGrantDuringUpdate).toBe(true)
    expect(approved.code).toEqual(expect.any(String))
    const stored = await env.txs.findBySlug(bound.row.slug)
    expect(stored?.cognitoRefreshCiphertext).toBeNull()
    expect(stored?.authorizationCodeHash).toBe(sha256Hex(approved.code!))
    const consumed = await env.txs.consumeCode({
      code: approved.code!,
      redirectUri: 'https://connector.example/cb',
      codeVerifier: verifier,
      oauthClientId: CLIENT,
    })
    expect(consumed.ok).toBe(true)
    const replay = await env.txs.consumeCode({
      code: approved.code!,
      redirectUri: 'https://connector.example/cb',
      codeVerifier: verifier,
      oauthClientId: CLIENT,
    })
    expect(replay).toEqual({ ok: false, error: 'invalid_grant' })
    expect((await env.grants.findForUser(7, CLIENT))?.status).toBe('revoked')
    expect(env.audits.some((row) => row.details['reason'] === 'code_replay')).toBe(true)
  })

  it('does not revoke the grant when PKCE or the redirect does not match', async () => {
    const { env, bound } = await connectorReady()
    const approved = await env.txs.approve({
      slug: bound.row.slug,
      csrfToken: bound.csrfToken,
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'x',
      cognitoRefresh: 'y',
      cognitoOriginJti: null,
      issueOpaque: true,
    })
    if (typeof approved === 'string' || approved.code == null) throw new Error('approve failed')
    expect(
      await env.txs.consumeCode({
        code: approved.code,
        redirectUri: 'https://connector.example/cb',
        codeVerifier: 'wrong-verifier',
        oauthClientId: CLIENT,
      }),
    ).toEqual({ ok: false, error: 'invalid_grant' })
    expect(
      await env.txs.consumeCode({
        code: approved.code,
        redirectUri: 'https://other.example/cb',
        codeVerifier: 'connector-verifier-0123456789abcd',
        oauthClientId: CLIENT,
      }),
    ).toEqual({ ok: false, error: 'invalid_grant' })
    expect((await env.grants.findForUser(7, CLIENT))?.status).toBe('active')
  })

  it('revokes the new grant when an old code is replayed after reconnect', async () => {
    const { env, verifier, bound } = await connectorReady()
    const first = await env.txs.approve({
      slug: bound.row.slug,
      csrfToken: bound.csrfToken,
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'x',
      cognitoRefresh: 'y',
      cognitoOriginJti: null,
      issueOpaque: true,
    })
    if (typeof first === 'string' || first.code == null) throw new Error('first approve')
    expect(
      (
        await env.txs.consumeCode({
          code: first.code,
          redirectUri: 'https://connector.example/cb',
          codeVerifier: verifier,
          oauthClientId: CLIENT,
        })
      ).ok,
    ).toBe(true)
    const again = await env.txs.insertConnector({
      redirectUri: 'https://connector.example/cb',
      connectorState: 'second',
      codeChallenge: pkceS256Challenge(verifier),
    })
    const bound2 = await env.txs.bindCallback({
      state: again.cognitoState,
      cognitoRefresh: 'cog-2',
      cognitoUsername: 'cognito-user',
      cognitoOriginJti: 'origin-2',
      userId: 7,
      nonce: again.nonce,
    })
    if (bound2 == null) throw new Error('second bind')
    const second = await env.txs.approve({
      slug: bound2.row.slug,
      csrfToken: bound2.csrfToken,
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'x',
      cognitoRefresh: 'y',
      cognitoOriginJti: null,
      issueOpaque: true,
    })
    if (typeof second === 'string') throw new Error('second approve')
    expect((await env.grants.findForUser(7, CLIENT))?.status).toBe('active')
    const replay = await env.txs.consumeCode({
      code: first.code,
      redirectUri: 'https://connector.example/cb',
      codeVerifier: verifier,
      oauthClientId: CLIENT,
    })
    expect(replay).toEqual({ ok: false, error: 'invalid_grant' })
    expect((await env.grants.findForUser(7, CLIENT))?.status).toBe('revoked')
  })

  it('deny revokes the pending refresh and a failed revoke keeps the ciphertext', async () => {
    const { env, bound } = await connectorReady()
    const denied = await env.txs.deny(bound.row.slug, bound.csrfToken)
    expect(denied).toMatchObject({ ok: true, kind: 'connector' })
    expect(env.revoked).toEqual(['cog-refresh'])
    expect((await env.txs.findBySlug(bound.row.slug))?.cognitoRefreshCiphertext).toBeNull()
    expect(await env.grants.findForUser(7, CLIENT)).toBeNull()

    const second = await connectorReady(env)
    env.failRevokes()
    const failed = await env.txs.deny(second.bound.row.slug, second.bound.csrfToken)
    expect(failed).toMatchObject({ ok: true })
    expect(
      (await env.txs.findBySlug(second.bound.row.slug))?.cognitoRefreshCiphertext,
    ).not.toBeNull()
    expect(await env.txs.deny(bound.row.slug, 'nope')).toBe('csrf')
    expect(await env.txs.deny('missing', 'x')).toBe('missing')
  })

  it('rejects a bad nonce, an expired transaction, and a rotated CSRF token', async () => {
    const env = harness()
    const inserted = await env.txs.insertSettings('settings-csrf')
    expect(await env.txs.pkceVerifier(inserted.row)).toBe(inserted.pkceVerifier)
    expect(
      await env.txs.bindCallback({
        state: inserted.cognitoState,
        cognitoRefresh: 'cog',
        cognitoUsername: 'u',
        cognitoOriginJti: null,
        userId: 7,
        nonce: 'wrong',
      }),
    ).toBeNull()
    const bound = await env.txs.bindCallback({
      state: inserted.cognitoState,
      cognitoRefresh: 'cog',
      cognitoUsername: 'u',
      cognitoOriginJti: null,
      userId: 7,
      nonce: inserted.nonce,
    })
    if (bound == null) throw new Error('bind')
    const rotated = await env.txs.rotateCsrf(inserted.row.slug)
    expect(rotated).toEqual(expect.any(String))
    expect(
      await env.txs.approve({
        slug: inserted.row.slug,
        csrfToken: bound.csrfToken,
        userId: 7,
        actorOrgId: 3,
        oauthClientId: CLIENT,
        cognitoUsername: 'u',
        cognitoRefresh: 'cog',
        cognitoOriginJti: null,
        issueOpaque: true,
      }),
    ).toBe('csrf')
    const approved = await env.txs.approve({
      slug: inserted.row.slug,
      csrfToken: rotated!,
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'u',
      cognitoRefresh: 'cog',
      cognitoOriginJti: null,
      issueOpaque: true,
    })
    if (typeof approved === 'string') throw new Error(approved)
    expect(approved.code).toBeNull()
    expect((await env.grants.findForUser(7, CLIENT))?.connectorRefreshHash).toBeNull()
    env.setNow(new Date('2026-01-01T00:20:00.000Z'))
    expect(await env.txs.rotateCsrf(inserted.row.slug)).toBeNull()
    expect(await env.txs.findByState('missing')).toBeNull()
    const bare = await env.txs.findBySlug(inserted.row.slug)
    if (bare == null) throw new Error('row')
    await expect(
      env.txs.pkceVerifier({ ...bare, cognitoPkceVerifierCiphertext: null }),
    ).rejects.toThrow('missing pkce verifier')
  })

  it('revokes abandoned refreshes outside the insert and skips a row that gained a code', async () => {
    const env = harness()
    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const blocking = new AssistantOAuthTransactionService(
      env.uow,
      env.grants,
      env.cipher,
      async (token) => {
        await gate
        env.revoked.push(token)
      },
      () => new Date('2026-01-01T00:00:00.000Z'),
      async () => 9,
    )
    const old = await blocking.insertConnector({
      redirectUri: 'https://connector.example/cb',
      connectorState: 'old',
      codeChallenge: 'challenge',
    })
    const stored = env.uow.txs.rows.get(old.row.id)
    if (stored == null) throw new Error('stored')
    stored.expiresAt = new Date('2025-12-31T00:00:00.000Z')
    stored.cognitoRefreshCiphertext = await env.cipher.encrypt(
      'assistant_oauth_transaction.cognito_refresh',
      `assistant_oauth_transaction:${stored.slug}`,
      'abandoned-refresh',
    )
    let enteredRun = false
    const originalRun = env.uow.run.bind(env.uow)
    env.uow.run = async (fn) => {
      enteredRun = true
      return originalRun(fn)
    }
    await blocking.insertConnector({
      redirectUri: 'https://connector.example/cb',
      connectorState: 'new',
      codeChallenge: 'challenge-2',
    })
    expect(enteredRun).toBe(false)
    expect(env.uow.txs.rows.has(old.row.id)).toBe(true)
    release?.()
    await Promise.all(blocking.pendingCleanups)
    expect(env.revoked).toContain('abandoned-refresh')
    expect(env.uow.txs.rows.has(old.row.id)).toBe(false)
  })

  it('caps cleanup at three rows and leaves a row when Cognito fails', async () => {
    const env = harness()
    env.failRevokes()
    const seeded: number[] = []
    for (let i = 0; i < 4; i += 1) {
      const row = await env.txs.insertConnector({
        redirectUri: 'https://connector.example/cb',
        connectorState: `s${i}`,
        codeChallenge: 'c',
      })
      const stored = env.uow.txs.rows.get(row.row.id)
      if (stored == null) throw new Error('stored')
      stored.expiresAt = new Date('2025-12-31T00:00:00.000Z')
      stored.cognitoRefreshCiphertext = `v1:assistant_oauth_transaction.cognito_refresh|assistant_oauth_transaction:${stored.slug}`
      env.cipher.plain.set(
        `assistant_oauth_transaction.cognito_refresh|assistant_oauth_transaction:${stored.slug}`,
        `refresh-${i}`,
      )
      seeded.push(stored.id)
    }
    const coded = env.uow.txs.rows.get(seeded[0]!)
    if (coded == null) throw new Error('coded')
    const originalFind = env.uow.txs.findBySlug.bind(env.uow.txs)
    env.uow.txs.findBySlug = async (slug) => {
      const row = await originalFind(slug)
      if (row?.id === coded.id) {
        const current = env.uow.txs.rows.get(coded.id)
        if (current != null) current.authorizationCodeHash = 'moved'
        return current == null ? row : { ...row, authorizationCodeHash: 'moved' }
      }
      return row
    }
    await env.txs.insertSettings('csrf')
    await Promise.all(env.txs.pendingCleanups)
    expect(env.uow.txs.rows.has(coded.id)).toBe(true)
    const remainingExpired = seeded.filter((id) => env.uow.txs.rows.has(id))
    expect(remainingExpired.length).toBeGreaterThanOrEqual(2)
  })

  it('deletes an expired row that never stored a refresh', async () => {
    const env = harness()
    const row = await env.txs.insertConnector({
      redirectUri: 'https://connector.example/cb',
      connectorState: 'bare',
      codeChallenge: 'c',
    })
    const stored = env.uow.txs.rows.get(row.row.id)
    if (stored == null) throw new Error('stored')
    stored.expiresAt = new Date('2025-12-31T00:00:00.000Z')
    await env.txs.insertSettings('csrf')
    await Promise.all(env.txs.pendingCleanups)
    expect(env.uow.txs.rows.has(row.row.id)).toBe(false)
    expect(
      await env.txs.approve({
        slug: 'missing',
        csrfToken: 'x',
        userId: 1,
        actorOrgId: 1,
        oauthClientId: CLIENT,
        cognitoUsername: 'u',
        cognitoRefresh: 'r',
        cognitoOriginJti: null,
        issueOpaque: false,
      }),
    ).toBe('missing')
    expect(
      await env.txs.consumeCode({
        code: 'none',
        redirectUri: 'https://connector.example/cb',
        codeVerifier: 'v',
        oauthClientId: CLIENT,
      }),
    ).toEqual({ ok: false, error: 'invalid_grant' })
  })

  it('rejects an expired code, a missing challenge, and a code whose refresh was already taken', async () => {
    const { env, verifier, bound } = await connectorReady()
    env.setNow(new Date('2026-01-01T00:20:00.000Z'))
    expect(
      await env.txs.approve({
        slug: bound.row.slug,
        csrfToken: bound.csrfToken,
        userId: 7,
        actorOrgId: 3,
        oauthClientId: CLIENT,
        cognitoUsername: 'u',
        cognitoRefresh: 'r',
        cognitoOriginJti: null,
        issueOpaque: true,
      }),
    ).toBe('expired')
    env.setNow(new Date('2026-01-01T00:00:00.000Z'))
    const fresh = await connectorReady()
    const approved = await fresh.env.txs.approve({
      slug: fresh.bound.row.slug,
      csrfToken: fresh.bound.csrfToken,
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'u',
      cognitoRefresh: 'r',
      cognitoOriginJti: null,
      issueOpaque: true,
    })
    if (typeof approved === 'string' || approved.code == null) throw new Error('approve')
    const stored = fresh.env.uow.txs.rows.get(fresh.bound.row.id)
    if (stored == null) throw new Error('stored')
    stored.codeExpiresAt = new Date('2025-01-01T00:00:00.000Z')
    expect(
      await fresh.env.txs.consumeCode({
        code: approved.code,
        redirectUri: 'https://connector.example/cb',
        codeVerifier: verifier,
        oauthClientId: CLIENT,
      }),
    ).toEqual({ ok: false, error: 'invalid_grant' })
    stored.codeExpiresAt = new Date('2026-01-01T00:02:00.000Z')
    stored.connectorCodeChallenge = null
    expect(
      await fresh.env.txs.consumeCode({
        code: approved.code,
        redirectUri: 'https://connector.example/cb',
        codeVerifier: verifier,
        oauthClientId: CLIENT,
      }),
    ).toEqual({ ok: false, error: 'invalid_grant' })
    stored.connectorCodeChallenge = pkceS256Challenge(verifier)
    stored.userId = null
    expect(
      await fresh.env.txs.consumeCode({
        code: approved.code,
        redirectUri: 'https://connector.example/cb',
        codeVerifier: verifier,
        oauthClientId: CLIENT,
      }),
    ).toEqual({ ok: false, error: 'invalid_grant' })
    stored.userId = 7
    expect(
      (
        await fresh.env.txs.consumeCode({
          code: approved.code,
          redirectUri: 'https://connector.example/cb',
          codeVerifier: verifier,
          oauthClientId: CLIENT,
        })
      ).ok,
    ).toBe(true)
    fresh.env.uow.grants.rows.clear()
    const replay = await fresh.env.txs.consumeCode({
      code: approved.code,
      redirectUri: 'https://connector.example/cb',
      codeVerifier: verifier,
      oauthClientId: CLIENT,
    })
    expect(replay).toEqual({ ok: false, error: 'invalid_grant' })
    const unbound = await fresh.env.txs.insertConnector({
      redirectUri: 'https://connector.example/cb',
      connectorState: 'late',
      codeChallenge: pkceS256Challenge(verifier),
    })
    expect(
      await fresh.env.txs.approve({
        slug: unbound.row.slug,
        csrfToken: 'nope',
        userId: 7,
        actorOrgId: 3,
        oauthClientId: CLIENT,
        cognitoUsername: 'u',
        cognitoRefresh: 'r',
        cognitoOriginJti: null,
        issueOpaque: true,
      }),
    ).toBe('csrf')
    const listed = fresh.env.uow.txs.listExpiredWithoutCode.bind(fresh.env.uow.txs)
    fresh.env.uow.txs.listExpiredWithoutCode = async () => {
      throw new Error('cleanup down')
    }
    await fresh.env.txs.insertSettings('again')
    await Promise.all(fresh.env.txs.pendingCleanups)
    fresh.env.uow.txs.listExpiredWithoutCode = listed
  })
})
