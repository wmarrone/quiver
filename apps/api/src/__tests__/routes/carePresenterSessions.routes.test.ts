import { CARE_PRESENTER_CLOSE_GRACE_MS, CARE_PRESENTER_STALE_AFTER_MS } from '@quiver/types'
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

function harness(initial: Principal = principal()) {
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

    it('403s starting under act-as and writes nothing', async () => {
      const h = harness(principal({ actingAsUserId: 77 }))
      const res = await request(h.app).post('/api/cdr/presenter-sessions').send(START)
      expect(res.status).toBe(403)
      expect(h.store.sessions).toHaveLength(0)
      expect(h.auditLog).not.toHaveBeenCalled()
    })

    it('403s the other session routes under act-as but allows end', async () => {
      const h = harness()
      const start = await request(h.app).post('/api/cdr/presenter-sessions').send(START)
      const slug = start.body.session.slug as string
      h.as(principal({ actingAsUserId: 77 }))
      expect(
        (await request(h.app).post(`/api/cdr/presenter-sessions/${slug}/heartbeat`)).status,
      ).toBe(403)
      expect(
        (
          await request(h.app).post(`/api/cdr/presenter-sessions/${slug}/screens`).send({
            kind: 'shown',
            screenKey: 'test-a',
            readiness: 'ready',
            isTestScreen: true,
          })
        ).status,
      ).toBe(403)
      const end = await request(h.app)
        .post(`/api/cdr/presenter-sessions/${slug}/end`)
        .send({ reason: 'acting_as_change' })
      expect(end.status).toBe(200)
      expect(end.body.session.status).toBe('ended')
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
})
