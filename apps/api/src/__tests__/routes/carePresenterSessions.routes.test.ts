import {
  CARE_PRESENTER_CLOSE_GRACE_MS,
  CARE_PRESENTER_SCREEN_GATE_DISABLED,
  CARE_PRESENTER_SESSION_NOT_FOUND,
  CARE_PRESENTER_STALE_AFTER_MS,
} from '@quiver/types'
import express from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { CARE_PRESENTER_AUDIT_ACTIONS } from '../../audit/carePresenterAuditActions'
import { createCdrRouter } from '../../routes/cdr'
import { createCarePresenterService } from '../../services/carePresenter/carePresenterService'
import {
  PRESENTER_ORG,
  PRESENTER_USER,
  createMemoryCarePresenterStore,
  presenterFixtures,
  slug24,
} from '../../services/carePresenter/__tests__/memoryCarePresenterStore'
import { testPrincipal } from '../testPrincipal'

const mockResolve = vi.fn()

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolve(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

type Principal = ReturnType<typeof testPrincipal>

function grant(keys: string[]) {
  mockResolve.mockResolvedValue({
    features: keys,
    decisions: Object.fromEntries(keys.map((k) => [k, { granted: true, visible: true }])),
  })
}

function principal(overrides: Partial<Principal> = {}): Principal {
  return testPrincipal({
    userId: PRESENTER_USER,
    orgId: PRESENTER_ORG,
    effectiveOrgId: PRESENTER_ORG,
    canAccessPhi: true,
    ...overrides,
  })
}

/** Operator at the keyboard, acting as user 77. The session stays owned by the operator. */
function actingAs(overrides: Partial<Principal> = {}): Principal {
  return principal({
    userId: 77,
    homeUserId: PRESENTER_USER,
    actingAsUserId: 77,
    ...overrides,
  })
}

function presenterAudits(auditLog: { mock: { calls: unknown[][] } }): unknown[][] {
  const actions: readonly string[] = Object.values(CARE_PRESENTER_AUDIT_ACTIONS)
  return auditLog.mock.calls.filter((call) => {
    const action = (call[0] as { action?: string }).action
    return action != null && actions.includes(action)
  })
}

function harness(
  initial: Principal = principal(),
  opts: { careVisitWorkspaceEnabled?: boolean } = {},
) {
  let now = new Date('2026-03-10T16:00:00Z')
  const store = createMemoryCarePresenterStore(presenterFixtures())
  const service = createCarePresenterService(store, () => now)
  const auditLog = vi.fn().mockResolvedValue(undefined)
  let current = initial
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.principal = current
    req.audit = { log: auditLog } as never
    next()
  })
  app.use(
    '/api/cdr',
    createCdrRouter({
      dataSource: { getRepository: () => ({}) } as unknown as DataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
      carePresenterService: service,
      ...(opts.careVisitWorkspaceEnabled !== undefined
        ? { isCareVisitWorkspaceEnabled: async () => opts.careVisitWorkspaceEnabled === true }
        : {}),
    }),
  )
  return {
    app,
    store,
    auditLog,
    as: (p: Principal) => {
      current = p
    },
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms)
    },
  }
}

const START = { patientSlug: slug24('patone'), visitSlug: slug24('visitone') }

describe('presenter session routes', () => {
  beforeEach(() => {
    mockResolve.mockReset()
    grant(['cdr.clinical-review.read'])
  })

  describe('denials', () => {
    it('403s every route when the caller lacks the clinical-review features', async () => {
      grant([])
      const { app } = harness()
      const calls = [
        request(app).post('/api/cdr/presenter-sessions').send(START),
        request(app).get('/api/cdr/presenter-sessions/active'),
        request(app).post('/api/cdr/presenter-sessions/abc/resume'),
        request(app).post('/api/cdr/presenter-sessions/abc/heartbeat'),
        request(app).post('/api/cdr/presenter-sessions/abc/screens').send({}),
        request(app).patch('/api/cdr/presenter-sessions/abc/visit').send({}),
        request(app).post('/api/cdr/presenter-sessions/abc/suspend'),
        request(app).post('/api/cdr/presenter-sessions/abc/end').send({}),
        request(app).get(`/api/cdr/patients/${slug24('patone')}/presenter-sessions`),
      ]
      for (const res of await Promise.all(calls)) expect(res.status).toBe(403)
    })

    it('403s when the caller cannot access PHI, and starts nothing', async () => {
      const h = harness(principal({ canAccessPhi: false }))
      const res = await request(h.app).post('/api/cdr/presenter-sessions').send(START)
      expect(res.status).toBe(403)
      expect(h.store.sessions).toHaveLength(0)
    })

    it('also admits a Bullseye viewer, the same gate as the chart', async () => {
      grant(['bullseye.viewer'])
      const { app } = harness()
      expect((await request(app).post('/api/cdr/presenter-sessions').send(START)).status).toBe(201)
    })

    it('403s starting under act-as when the caller lacks the clinical grant, and writes no presenter audit', async () => {
      grant([])
      const h = harness(actingAs())
      const res = await request(h.app).post('/api/cdr/presenter-sessions').send(START)
      expect(res.status).toBe(403)
      expect(h.store.sessions).toHaveLength(0)
      expect(presenterAudits(h.auditLog)).toHaveLength(0)
    })

    it('starts under act-as, stores the target, and names them in history', async () => {
      const h = harness(actingAs())
      const start = await request(h.app).post('/api/cdr/presenter-sessions').send(START)
      expect(start.status).toBe(201)
      expect(h.store.sessions[0]?.presenterUserId).toBe(PRESENTER_USER)
      expect(h.store.sessions[0]?.actingAsUserId).toBe(77)
      expect(start.body.session.actingAs).toEqual({
        slug: slug24('actas'),
        displayName: 'Ada Target',
      })
      const [, who] = h.auditLog.mock.calls.find(
        (call) => (call[0] as { action: string }).action === CARE_PRESENTER_AUDIT_ACTIONS.started,
      )!
      expect(who).toMatchObject({ homeUserId: PRESENTER_USER, actingAsUserId: 77 })
      const listed = await request(h.app).get(
        `/api/cdr/patients/${slug24('patone')}/presenter-sessions`,
      )
      expect(listed.status).toBe(200)
      expect(listed.body.items[0].session.actingAs.displayName).toBe('Ada Target')
    })

    it('ends under act-as, and the end audit keeps the stored target after act-as stops', async () => {
      const h = harness(actingAs())
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      h.auditLog.mockClear()
      const ended = await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/end`)
        .send({ reason: 'provider_end' })
      expect(ended.status).toBe(200)
      expect(h.auditLog.mock.calls[0]![0]).toMatchObject({
        action: CARE_PRESENTER_AUDIT_ACTIONS.ended,
        actingAsUserId: 77,
      })
      const again = harness()
      const slug2 = (await request(again.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      again.store.sessions[0]!.actingAsUserId = 77
      again.as(principal())
      again.auditLog.mockClear()
      const stopped = await request(again.app)
        .post(`/api/cdr/presenter-sessions/${slug2}/end`)
        .send({ reason: 'acting_as_change' })
      expect(stopped.status).toBe(200)
      expect(again.auditLog.mock.calls[0]![0]).toMatchObject({ actingAsUserId: 77 })
      expect(again.auditLog.mock.calls[0]![1]).toMatchObject({ actingAsUserId: null })
    })

    it('404s resume when acting-as no longer matches, then resume and heartbeat of the ended row write no second end', async () => {
      const h = harness(actingAs())
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      h.as(principal())
      h.auditLog.mockClear()
      const resumed = await request(h.app).post(`/api/cdr/presenter-sessions/${slug}/resume`)
      expect(resumed.status).toBe(404)
      expect(resumed.body.code).toBe(CARE_PRESENTER_SESSION_NOT_FOUND)
      expect(h.store.sessions[0]?.endReason).toBe('acting_as_change')
      expect(presenterAudits(h.auditLog)).toHaveLength(1)
      expect(h.auditLog.mock.calls[0]![0]).toMatchObject({
        action: CARE_PRESENTER_AUDIT_ACTIONS.ended,
        actingAsUserId: 77,
        details: { reason: 'acting_as_change', finalizedBy: 'server' },
      })
      h.auditLog.mockClear()
      const again = await request(h.app).post(`/api/cdr/presenter-sessions/${slug}/resume`)
      expect(again.status).toBe(200)
      expect(again.body.session.status).toBe('ended')
      expect(
        presenterAudits(h.auditLog).map((call) => (call[0] as { action: string }).action),
      ).not.toContain(CARE_PRESENTER_AUDIT_ACTIONS.ended)
      const beat = await request(h.app).post(`/api/cdr/presenter-sessions/${slug}/heartbeat`)
      expect(beat.status).toBe(200)
      expect(beat.body.session.status).toBe('ended')
      expect(
        presenterAudits(h.auditLog).map((call) => (call[0] as { action: string }).action),
      ).not.toContain(CARE_PRESENTER_AUDIT_ACTIONS.ended)
    })

    it('404s a heartbeat that starts act-as on a session that was not, and audits the end once', async () => {
      const h = harness()
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      h.as(actingAs())
      h.auditLog.mockClear()
      const [beat, screen] = await Promise.all([
        request(h.app).post(`/api/cdr/presenter-sessions/${slug}/heartbeat`),
        request(h.app).post(`/api/cdr/presenter-sessions/${slug}/screens`).send({
          kind: 'shown',
          screenKey: 'test-a',
          readiness: 'ready',
          isTestScreen: true,
        }),
      ])
      expect([beat.status, screen.status].sort()).toEqual(expect.arrayContaining([404]))
      const ended = presenterAudits(h.auditLog).filter(
        (call) => (call[0] as { action: string }).action === CARE_PRESENTER_AUDIT_ACTIONS.ended,
      )
      expect(ended).toHaveLength(1)
      expect(h.store.sessions[0]?.endReason).toBe('acting_as_change')
    })

    it('404s a patient or visit in another org', async () => {
      const { app } = harness()
      const res = await request(app)
        .post('/api/cdr/presenter-sessions')
        .send({ patientSlug: slug24('foreign'), visitSlug: slug24('visitforeign') })
      expect(res.status).toBe(404)
    })

    it("404s another user's session, and does not end it", async () => {
      const h = harness()
      const start = await request(h.app).post('/api/cdr/presenter-sessions').send(START)
      const slug = start.body.session.slug as string
      h.as(principal({ userId: 4, homeUserId: 4 }))
      const res = await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/end`)
        .send({ reason: 'provider_end' })
      expect(res.status).toBe(404)
      expect(h.store.sessions[0]!.endedAt).toBeNull()
    })

    it('404s a session when the caller is in another org', async () => {
      const h = harness()
      const start = await request(h.app).post('/api/cdr/presenter-sessions').send(START)
      h.as(principal({ orgId: 99, effectiveOrgId: 99 }))
      const res = await request(h.app).post(
        `/api/cdr/presenter-sessions/${start.body.session.slug}/heartbeat`,
      )
      expect(res.status).toBe(404)
    })
  })

  describe('start', () => {
    it('409s a second open session and names the first', async () => {
      const h = harness()
      const first = await request(h.app).post('/api/cdr/presenter-sessions').send(START)
      const second = await request(h.app).post('/api/cdr/presenter-sessions').send(START)
      expect(second.status).toBe(409)
      expect(second.body.existingSessionSlug).toBe(first.body.session.slug)
    })

    it('rejects unknown keys and a missing visit', async () => {
      const { app } = harness()
      expect(
        (
          await request(app)
            .post('/api/cdr/presenter-sessions')
            .send({ ...START, orgId: 3 })
        ).status,
      ).toBe(400)
      expect(
        (
          await request(app)
            .post('/api/cdr/presenter-sessions')
            .send({ patientSlug: slug24('patone') })
        ).status,
      ).toBe(400)
    })

    it('audits with numeric ids only, never a name or date of birth', async () => {
      const h = harness()
      const res = await request(h.app).post('/api/cdr/presenter-sessions').send(START)
      expect(res.status).toBe(201)
      expect(res.body.label).toMatchObject({ givenName: 'Test', familyName: 'Patient' })
      const [event] = h.auditLog.mock.calls[0]!
      expect(event.action).toBe(CARE_PRESENTER_AUDIT_ACTIONS.started)
      expect(event.details).toEqual({ patientId: 10, visitId: '100' })
      const serialized = JSON.stringify(event)
      for (const phi of ['Test', 'Patient', '1950-01-02', slug24('patone')]) {
        expect(serialized).not.toContain(phi)
      }
    })

    it('fails closed: no session survives when the audit write fails', async () => {
      const h = harness()
      h.auditLog.mockRejectedValue(new Error('down'))
      const res = await request(h.app).post('/api/cdr/presenter-sessions').send(START)
      expect(res.status).toBe(500)
      // The row that was inserted before the audit write is closed, not left open and unaudited.
      expect(h.store.sessions.filter((s) => s.endedAt == null)).toHaveLength(0)
      h.auditLog.mockResolvedValue(undefined)
      const retry = await request(h.app).post('/api/cdr/presenter-sessions').send(START)
      expect(retry.status).toBe(201)
    })

    it('does not let a session left open in one org block starting one in another', async () => {
      const h = harness()
      const inA = await request(h.app).post('/api/cdr/presenter-sessions').send(START)
      expect(inA.status).toBe(201)
      h.as(principal({ orgId: 99, effectiveOrgId: 99 }))
      const inB = await request(h.app)
        .post('/api/cdr/presenter-sessions')
        .send({ patientSlug: slug24('foreign'), visitSlug: slug24('visitforeign') })
      expect(inB.status).toBe(201)
    })

    it('finalizes the same user’s stale session from another org, audited in the org it belongs to', async () => {
      const h = harness()
      await request(h.app).post('/api/cdr/presenter-sessions').send(START)
      h.advance(CARE_PRESENTER_STALE_AFTER_MS + 1_000)
      h.auditLog.mockClear()
      h.as(principal({ orgId: 99, effectiveOrgId: 99 }))
      const res = await request(h.app).get('/api/cdr/presenter-sessions/active')
      expect(res.status).toBe(200)
      expect(h.store.sessions[0]!.endReason).toBe('unknown')
      expect(h.auditLog.mock.calls[0]![0]).toMatchObject({
        action: CARE_PRESENTER_AUDIT_ACTIONS.ended,
        actorUserId: PRESENTER_USER,
        actorOrgId: PRESENTER_ORG,
        // Org A's audit shows its own session ending; org B's audit never holds org A's ids.
        effectiveOrgId: PRESENTER_ORG,
        actingAsUserId: null,
      })
    })
  })

  describe('screens and visits', () => {
    it('records a screen once however often the provider repeats it', async () => {
      const h = harness()
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      const body = { kind: 'shown', screenKey: 'test-a', readiness: 'ready', isTestScreen: true }
      const a = await request(h.app).post(`/api/cdr/presenter-sessions/${slug}/screens`).send(body)
      const b = await request(h.app).post(`/api/cdr/presenter-sessions/${slug}/screens`).send(body)
      expect(a.body.deduped).toBe(false)
      expect(b.body.deduped).toBe(true)
      expect(h.store.screens).toHaveLength(1)
    })

    it('records p01-before-testing (isTestScreen: false) and enforces feature, PHI, and strict payload gates (QVR-225-AC3)', async () => {
      const h = harness(principal(), { careVisitWorkspaceEnabled: true })
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      const p01Body = {
        kind: 'shown',
        screenKey: 'p01-before-testing',
        readiness: 'ready',
        isTestScreen: false,
      }

      const shown = await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/screens`)
        .send(p01Body)
      expect(shown.status).toBe(200)
      expect(shown.body.deduped).toBe(false)
      expect(shown.body.screen).toMatchObject({
        screenKey: 'p01-before-testing',
        readiness: 'ready',
        isTestScreen: false,
      })
      expect(h.store.screens).toHaveLength(1)
      expect(h.store.screens[0]).toMatchObject({
        screenKey: 'p01-before-testing',
        readiness: 'ready',
        isTestScreen: false,
      })

      // Rejects any unallowlisted extra field on the shown-screen request body.
      const extraField = await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/screens`)
        .send({ ...p01Body, providerNotes: 'must not persist' })
      expect(extraField.status).toBe(400)
      expect(h.store.screens).toHaveLength(1)

      // Denial: missing clinical-review / Bullseye feature returns 403 and writes nothing.
      grant([])
      const noFeature = await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/screens`)
        .send(p01Body)
      expect(noFeature.status).toBe(403)
      expect(h.store.screens).toHaveLength(1)

      // Denial: canAccessPhi === false returns 403 and writes nothing.
      grant(['cdr.clinical-review.read'])
      h.as(principal({ canAccessPhi: false }))
      const noPhi = await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/screens`)
        .send(p01Body)
      expect(noPhi.status).toBe(403)
      expect(h.store.screens).toHaveLength(1)
    })

    it('closes the open screen when the wall leaves live, then records the same key again', async () => {
      const h = harness()
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      const shown = { kind: 'shown', screenKey: 'test-a', readiness: 'ready', isTestScreen: true }
      await request(h.app).post(`/api/cdr/presenter-sessions/${slug}/screens`).send(shown)
      const hidden = await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/screens`)
        .send({ kind: 'hidden' })
      expect(hidden.status).toBe(200)
      expect(hidden.body.screen.hiddenAt).toEqual(expect.any(String))
      const again = await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/screens`)
        .send(shown)
      expect(again.body.deduped).toBe(false)
      expect(h.store.screens).toHaveLength(2)
    })

    it('404s a missing visit without ending the session', async () => {
      const h = harness()
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      const res = await request(h.app)
        .patch(`/api/cdr/presenter-sessions/${slug}/visit`)
        .send({ visitSlug: slug24('missing') })
      expect(res.status).toBe(404)
      expect(res.body.title).toBe('Visit not found')
      expect(res.body.code).toBeUndefined()
      expect(h.store.sessions[0]?.endedAt).toBeNull()
    })

    it('409s a visit on a different day and leaves the session open', async () => {
      const h = harness()
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      const res = await request(h.app)
        .patch(`/api/cdr/presenter-sessions/${slug}/visit`)
        .send({ visitSlug: slug24('visitthree') })
      expect(res.status).toBe(409)
      expect(h.store.sessions[0]!.endedAt).toBeNull()
      const same = await request(h.app)
        .patch(`/api/cdr/presenter-sessions/${slug}/visit`)
        .send({ visitSlug: slug24('visittwo') })
      expect(same.status).toBe(200)
    })

    it('rejects an empty visit patch body', async () => {
      const h = harness()
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      expect(
        (await request(h.app).patch(`/api/cdr/presenter-sessions/${slug}/visit`).send({})).status,
      ).toBe(400)
    })
  })

  describe('end and lazy finalization', () => {
    it('refuses a server-only reason from the client', async () => {
      const h = harness()
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      for (const reason of ['unplanned_close', 'unknown', 'superseded', 'nonsense']) {
        const res = await request(h.app)
          .post(`/api/cdr/presenter-sessions/${slug}/end`)
          .send({ reason })
        expect(res.status).toBe(400)
      }
    })

    it('audits the end once, with the reason, and not again on repeat', async () => {
      const h = harness()
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      h.auditLog.mockClear()
      await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/end`)
        .send({ reason: 'logout' })
      await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/end`)
        .send({ reason: 'logout' })
      expect(h.auditLog).toHaveBeenCalledTimes(1)
      expect(h.auditLog.mock.calls[0]![0]).toMatchObject({
        action: CARE_PRESENTER_AUDIT_ACTIONS.ended,
        details: { reason: 'logout' },
      })
    })

    it('finalizes an abandoned session on the next request, audited under the presenter', async () => {
      const h = harness()
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      await request(h.app).post(`/api/cdr/presenter-sessions/${slug}/suspend`)
      h.advance(CARE_PRESENTER_CLOSE_GRACE_MS + 1_000)
      h.auditLog.mockClear()
      // A different staff member in the same org triggers the sweep.
      h.as(principal({ userId: 4, homeUserId: 4 }))
      const res = await request(h.app).get('/api/cdr/presenter-sessions/active')
      expect(res.status).toBe(200)
      expect(res.body.session).toBeNull()
      expect(h.store.sessions[0]!.endReason).toBe('unplanned_close')
      const [event] = h.auditLog.mock.calls[0]!
      expect(event).toMatchObject({
        action: CARE_PRESENTER_AUDIT_ACTIONS.ended,
        actorUserId: PRESENTER_USER,
        actorOrgId: PRESENTER_ORG,
        actingAsUserId: null,
        details: { reason: 'unplanned_close', finalizedBy: 'server' },
      })
    })

    it('does not copy the caller’s act-as target onto a row for another presenter’s session', async () => {
      const h = harness()
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      await request(h.app).post(`/api/cdr/presenter-sessions/${slug}/suspend`)
      h.advance(CARE_PRESENTER_CLOSE_GRACE_MS + 1_000)
      h.auditLog.mockClear()
      // Ending is allowed under act-as and sweeps first, so this caller finalizes someone else's row.
      h.as(principal({ userId: 4, homeUserId: 4, actingAsUserId: 77 }))
      await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/end`)
        .send({ reason: 'acting_as_change' })
      expect(h.auditLog.mock.calls[0]![0]).toMatchObject({
        actorUserId: PRESENTER_USER,
        actingAsUserId: null,
      })
    })

    it('keeps a swept session’s stored acting-as even when the caller is someone else', async () => {
      const h = harness(actingAs())
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      await request(h.app).post(`/api/cdr/presenter-sessions/${slug}/suspend`)
      h.advance(CARE_PRESENTER_CLOSE_GRACE_MS + 1_000)
      h.auditLog.mockClear()
      h.as(principal({ userId: 4, homeUserId: 4, actingAsUserId: null }))
      await request(h.app).get('/api/cdr/presenter-sessions/active')
      expect(h.auditLog.mock.calls[0]![0]).toMatchObject({
        actorUserId: PRESENTER_USER,
        actingAsUserId: 77,
        details: { finalizedBy: 'server' },
      })
    })

    it('resume inside the grace keeps the session and audits it', async () => {
      const h = harness()
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      await request(h.app).post(`/api/cdr/presenter-sessions/${slug}/suspend`)
      h.advance(3_000)
      h.auditLog.mockClear()
      const res = await request(h.app).post(`/api/cdr/presenter-sessions/${slug}/resume`)
      expect(res.status).toBe(200)
      expect(res.body.session.status).toBe('active')
      expect(res.body.label).toMatchObject({ familyName: 'Patient' })
      expect(h.auditLog.mock.calls[0]![0].action).toBe(CARE_PRESENTER_AUDIT_ACTIONS.resumed)
    })
  })

  describe('history', () => {
    it('lists a patient’s sessions and audits the read without PHI', async () => {
      const h = harness()
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string
      await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/screens`)
        .send({ kind: 'shown', screenKey: 'test-a', readiness: 'ready', isTestScreen: true })
      h.auditLog.mockClear()
      const res = await request(h.app).get(
        `/api/cdr/patients/${slug24('patone')}/presenter-sessions?visit=${slug24('visitone')}`,
      )
      expect(res.status).toBe(200)
      expect(res.body.items).toHaveLength(1)
      expect(res.body.items[0].screens).toHaveLength(1)
      const [event] = h.auditLog.mock.calls[0]!
      expect(event.action).toBe(CARE_PRESENTER_AUDIT_ACTIONS.list)
      // The read names the patient by numeric id, and carries no name, date of birth, or slug.
      expect(event).toMatchObject({ resourceType: 'cdr_patient', resourceId: 10 })
      const serialized = JSON.stringify(event)
      for (const phi of ['Test', 'Patient', '1950-01-02', slug24('patone')]) {
        expect(serialized).not.toContain(phi)
      }
    })

    it('404s a patient in another org', async () => {
      const { app } = harness()
      expect(
        (await request(app).get(`/api/cdr/patients/${slug24('foreign')}/presenter-sessions`))
          .status,
      ).toBe(404)
    })
  })

  describe('Care screen rollout gate (QVR-268-AC1c / BH268P-4)', () => {
    it('refuses a non-test screen with 403 presenter_screen_gate_disabled even when client lies isTestScreen: true, writes zero rows, and leaves session open', async () => {
      const h = harness(principal(), { careVisitWorkspaceEnabled: false })
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string

      const res = await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/screens`)
        .send({
          kind: 'shown',
          screenKey: 'care-audiogram',
          readiness: 'ready',
          isTestScreen: true,
        })

      expect(res.status).toBe(403)
      expect(res.body.code).toBe(CARE_PRESENTER_SCREEN_GATE_DISABLED)

      const history = await request(h.app).get(
        `/api/cdr/patients/${slug24('patone')}/presenter-sessions?visit=${slug24('visitone')}`,
      )
      expect(history.status).toBe(200)
      expect(history.body.items[0].screens).toHaveLength(0)

      const active = await request(h.app).get('/api/cdr/presenter-sessions/active')
      expect(active.status).toBe(200)
      expect(active.body.session.slug).toBe(slug)
    })

    it('derives isTestScreen server-side for known test screens while the gate is off', async () => {
      const h = harness(principal(), { careVisitWorkspaceEnabled: false })
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string

      const res = await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/screens`)
        .send({
          kind: 'shown',
          screenKey: 'test-display-check',
          readiness: 'ready',
          isTestScreen: false,
        })

      expect(res.status).toBe(200)
      expect(res.body.screen.isTestScreen).toBe(true)
    })

    it('allows non-test Care screens when the gate is enabled and forces isTestScreen: false', async () => {
      const h = harness(principal(), { careVisitWorkspaceEnabled: true })
      const slug = (await request(h.app).post('/api/cdr/presenter-sessions').send(START)).body
        .session.slug as string

      const res = await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/screens`)
        .send({
          kind: 'shown',
          screenKey: 'care-audiogram',
          readiness: 'ready',
          isTestScreen: true,
        })

      expect(res.status).toBe(200)
      expect(res.body.screen.screenKey).toBe('care-audiogram')
      expect(res.body.screen.isTestScreen).toBe(false)
    })
  })
})
