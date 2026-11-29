import { CARE_PRESENTER_CLOSE_GRACE_MS, CARE_PRESENTER_STALE_AFTER_MS } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { createCarePresenterService } from '../carePresenterService'
import {
  PRESENTER_ORG,
  PRESENTER_USER,
  createMemoryCarePresenterStore,
  presenterFixtures,
  slug24,
} from './memoryCarePresenterStore'

function setup() {
  let now = new Date('2026-03-10T16:00:00Z')
  const store = createMemoryCarePresenterStore(presenterFixtures())
  const service = createCarePresenterService(store, () => now)
  const advance = (ms: number) => {
    now = new Date(now.getTime() + ms)
  }
  const base = { orgId: PRESENTER_ORG, presenterUserId: PRESENTER_USER }
  const sweepBy = { orgId: PRESENTER_ORG, userId: PRESENTER_USER }
  async function start(visitSlug = slug24('visitone')) {
    const out = await service.start({ ...base, patientSlug: slug24('patone'), visitSlug })
    if (out.kind !== 'ok') throw new Error(`start failed: ${out.kind}`)
    return out
  }
  return { store, service, advance, base, sweepBy, start }
}

describe('presenter session service', () => {
  it('refuses a second open session for the same user and names the first (AC-51)', async () => {
    const { service, base, start } = setup()
    const first = await start()
    const second = await service.start({
      ...base,
      patientSlug: slug24('patone'),
      visitSlug: slug24('visitone'),
    })
    expect(second).toEqual({ kind: 'conflict', existingSessionSlug: first.session.slug })
  })

  it('does not find a patient or visit in another org (AC-35)', async () => {
    const { service, base } = setup()
    expect(
      await service.start({
        ...base,
        patientSlug: slug24('foreign'),
        visitSlug: slug24('visitforeign'),
      }),
    ).toEqual({
      kind: 'not_found',
    })
  })

  it('rejects a visit that belongs to a different patient', async () => {
    const { service, base } = setup()
    expect(
      await service.start({
        ...base,
        patientSlug: slug24('patone'),
        visitSlug: slug24('visitother'),
      }),
    ).toEqual({
      kind: 'not_found',
    })
  })

  it("treats another user's session as not found for every action (AC-52)", async () => {
    const { service, base, start } = setup()
    const { session } = await start()
    const intruder = { orgId: base.orgId, presenterUserId: 4, slug: session.slug }
    expect((await service.heartbeat(intruder)).kind).toBe('not_found')
    expect((await service.suspend(intruder)).kind).toBe('not_found')
    expect((await service.resume(intruder)).kind).toBe('not_found')
    expect((await service.end({ ...intruder, reason: 'provider_end' })).kind).toBe('not_found')
    expect(
      (
        await service.recordScreen({
          ...intruder,
          kind: 'shown',
          screenKey: 'test-a',
          readiness: 'ready',
          isTestScreen: true,
        })
      ).kind,
    ).toBe('not_found')
  })

  it('does not record the same live screen twice (AC-30, AC-64)', async () => {
    const { service, base, start, store } = setup()
    const { session } = await start()
    const input = {
      ...base,
      slug: session.slug,
      kind: 'shown' as const,
      screenKey: 'test-a',
      readiness: 'ready' as const,
      isTestScreen: true,
    }
    const first = await service.recordScreen(input)
    const again = await service.recordScreen(input)
    expect(first).toMatchObject({ kind: 'ok', deduped: false })
    expect(again).toMatchObject({ kind: 'ok', deduped: true })
    expect(store.screens).toHaveLength(1)
  })

  it('closes the open screen on hide, then records the same key again as a new row', async () => {
    const { service, base, start, advance, store } = setup()
    const { session } = await start()
    const shown = {
      ...base,
      slug: session.slug,
      kind: 'shown' as const,
      screenKey: 'test-a',
      readiness: 'ready' as const,
      isTestScreen: true,
    }
    await service.recordScreen(shown)
    advance(10_000)
    const hidden = await service.recordScreen({ ...base, slug: session.slug, kind: 'hidden' })
    expect(hidden).toMatchObject({ kind: 'ok', deduped: false })
    expect(hidden.kind === 'ok' ? hidden.screen?.hiddenAt : null).not.toBeNull()
    expect(store.screens[0]!.hiddenAt).not.toBeNull()
    advance(5_000)
    const again = await service.recordScreen(shown)
    expect(again).toMatchObject({ kind: 'ok', deduped: false })
    expect(store.screens).toHaveLength(2)
    expect(store.screens[1]!.seq).toBeGreaterThan(store.screens[0]!.seq)
  })

  it('closes the previous screen with a duration when a new one is shown', async () => {
    const { service, base, start, advance, store } = setup()
    const { session } = await start()
    const common = {
      ...base,
      slug: session.slug,
      kind: 'shown' as const,
      readiness: 'ready' as const,
      isTestScreen: true,
    }
    await service.recordScreen({ ...common, screenKey: 'test-a' })
    advance(42_000)
    await service.recordScreen({ ...common, screenKey: 'test-b' })
    const [first, second] = store.screens
    expect(first!.hiddenAt).not.toBeNull()
    expect(second!.hiddenAt).toBeNull()
    const records = await service.listForPatient({
      orgId: base.orgId,
      patientSlug: slug24('patone'),
      visitSlug: null,
    })
    expect(records!.items[0]!.screens[0]!.durationSeconds).toBe(42)
  })

  describe('visit change (AC-42)', () => {
    it('continues across visits on the same day for the same patient', async () => {
      const { service, base, start } = setup()
      const { session } = await start(slug24('visitone'))
      const out = await service.changeVisit({
        ...base,
        slug: session.slug,
        visitSlug: slug24('visittwo'),
      })
      expect(out.kind).toBe('ok')
    })

    it('requires a new session for a visit on a different day', async () => {
      const { service, base, start } = setup()
      const { session } = await start(slug24('visitone'))
      expect(
        await service.changeVisit({ ...base, slug: session.slug, visitSlug: slug24('visitthree') }),
      ).toEqual({
        kind: 'visit_change_required',
      })
    })

    it('reports a missing visit without ending the session', async () => {
      const { service, store, base, start } = setup()
      const { session } = await start(slug24('visitone'))
      expect(
        await service.changeVisit({ ...base, slug: session.slug, visitSlug: slug24('missing') }),
      ).toEqual({ kind: 'visit_not_found' })
      expect(store.sessions[0]?.endedAt).toBeNull()
    })

    it('requires a new session for a different patient', async () => {
      const { service, base, start } = setup()
      const { session } = await start(slug24('visitone'))
      expect(
        await service.changeVisit({ ...base, slug: session.slug, visitSlug: slug24('visitother') }),
      ).toEqual({
        kind: 'visit_change_required',
      })
    })

    it('judges the day in the location time zone, not UTC', async () => {
      const fx = presenterFixtures()
      const at = (id: string, slug: string, iso: string) => ({
        id,
        slug,
        orgId: PRESENTER_ORG,
        patientId: 10,
        scheduledAt: new Date(iso),
        timeZone: 'America/Chicago',
        appointmentTypeKey: null,
      })
      fx.visits.push(
        // Same UTC date, different Chicago dates: 23:30 on the 10th and 00:30 on the 11th.
        at('200', slug24('lateone'), '2026-03-11T04:30:00Z'),
        at('201', slug24('earlytwo'), '2026-03-11T05:30:00Z'),
        // Different UTC dates, same Chicago date: 15:00 on the 10th and 20:00 on the 10th.
        at('202', slug24('eveningten'), '2026-03-11T01:00:00Z'),
      )
      const run = async (from: string, to: string) => {
        const service = createCarePresenterService(
          createMemoryCarePresenterStore(structuredClone(fx)),
          () => new Date('2026-03-10T16:00:00Z'),
        )
        const base = { orgId: PRESENTER_ORG, presenterUserId: PRESENTER_USER }
        const started = await service.start({
          ...base,
          patientSlug: slug24('patone'),
          visitSlug: from,
        })
        if (started.kind !== 'ok') throw new Error('start failed')
        return (await service.changeVisit({ ...base, slug: started.session.slug, visitSlug: to }))
          .kind
      }
      expect(await run(slug24('lateone'), slug24('earlytwo'))).toBe('visit_change_required')
      expect(await run(slug24('visitone'), slug24('eveningten'))).toBe('ok')
    })
  })

  describe('sweep', () => {
    it('ends a suspended session as unplanned_close after the grace (AC-47)', async () => {
      const { service, base, sweepBy, start, advance } = setup()
      const { session } = await start()
      await service.suspend({ ...base, slug: session.slug })
      advance(CARE_PRESENTER_CLOSE_GRACE_MS - 1)
      expect(await service.sweep(sweepBy)).toHaveLength(0)
      advance(2)
      const done = await service.sweep(sweepBy)
      expect(done).toHaveLength(1)
      expect(done[0]).toMatchObject({
        endReason: 'unplanned_close',
        presenterUserId: PRESENTER_USER,
      })
    })

    it('lets a resume inside the grace keep the session open', async () => {
      const { service, base, sweepBy, start, advance } = setup()
      const { session } = await start()
      await service.suspend({ ...base, slug: session.slug })
      advance(5_000)
      await service.resume({ ...base, slug: session.slug })
      advance(CARE_PRESENTER_CLOSE_GRACE_MS)
      expect(await service.sweep(sweepBy)).toHaveLength(0)
      expect((await service.findActive(base))?.status).toBe('active')
    })

    it('ends a session with no heartbeat after five minutes as unknown', async () => {
      const { service, sweepBy, start, advance } = setup()
      await start()
      advance(CARE_PRESENTER_STALE_AFTER_MS + 1)
      const done = await service.sweep(sweepBy)
      expect(done[0]).toMatchObject({ endReason: 'unknown' })
    })

    it('keeps a session alive while heartbeats arrive', async () => {
      const { service, base, sweepBy, start, advance } = setup()
      const { session } = await start()
      for (let i = 0; i < 6; i += 1) {
        advance(60_000)
        await service.heartbeat({ ...base, slug: session.slug })
      }
      expect(await service.sweep(sweepBy)).toHaveLength(0)
    })

    it('frees the user to start a new session once a stale one is swept', async () => {
      const { service, base, sweepBy, start, advance } = setup()
      await start()
      advance(CARE_PRESENTER_STALE_AFTER_MS + 1)
      await service.sweep(sweepBy)
      expect(
        (
          await service.start({
            ...base,
            patientSlug: slug24('patone'),
            visitSlug: slug24('visitone'),
          })
        ).kind,
      ).toBe('ok')
    })
  })

  it('end is idempotent and never overwrites the first reason', async () => {
    const { service, base, start } = setup()
    const { session } = await start()
    const first = await service.end({ ...base, slug: session.slug, reason: 'provider_end' })
    const second = await service.end({ ...base, slug: session.slug, reason: 'logout' })
    expect(first.kind).toBe('ended')
    expect(second.kind).toBe('already_ended')
    expect(second.kind === 'already_ended' && second.session.endReason).toBe('provider_end')
  })

  it('filters history by visit, including sessions that moved to that visit', async () => {
    const { service, base, start } = setup()
    const { session } = await start(slug24('visitone'))
    await service.changeVisit({ ...base, slug: session.slug, visitSlug: slug24('visittwo') })
    const one = await service.listForPatient({
      orgId: base.orgId,
      patientSlug: slug24('patone'),
      visitSlug: slug24('visittwo'),
    })
    const three = await service.listForPatient({
      orgId: base.orgId,
      patientSlug: slug24('patone'),
      visitSlug: slug24('visitthree'),
    })
    expect(one!.items).toHaveLength(1)
    expect(three!.items).toHaveLength(0)
  })

  describe('one open session per user per org', () => {
    const otherOrgFixtures = () => {
      const fx = presenterFixtures()
      fx.patients.push({
        id: 91,
        orgId: 99,
        slug: slug24('otherpat'),
        givenName: 'Else',
        familyName: 'Where',
        dateOfBirth: null,
      })
      fx.visits.push({
        id: '910',
        slug: slug24('othervisit'),
        orgId: 99,
        patientId: 91,
        scheduledAt: new Date('2026-03-10T15:00:00Z'),
        timeZone: 'America/Chicago',
        appointmentTypeKey: null,
      })
      return fx
    }

    it('lets a user with a session left open in one org start one in another', async () => {
      let now = new Date('2026-03-10T16:00:00Z')
      const store = createMemoryCarePresenterStore(otherOrgFixtures())
      const service = createCarePresenterService(store, () => now)
      const inA = await service.start({
        orgId: PRESENTER_ORG,
        presenterUserId: PRESENTER_USER,
        patientSlug: slug24('patone'),
        visitSlug: slug24('visitone'),
      })
      expect(inA.kind).toBe('ok')
      // The browser crashed: no suspend, no end. A minute later the user presents in the other org.
      now = new Date(now.getTime() + 60_000)
      const inB = await service.start({
        orgId: 99,
        presenterUserId: PRESENTER_USER,
        patientSlug: slug24('otherpat'),
        visitSlug: slug24('othervisit'),
      })
      expect(inB.kind).toBe('ok')
    })

    it("finalizes the user's stale session in another org when they act, naming that org", async () => {
      let now = new Date('2026-03-10T16:00:00Z')
      const store = createMemoryCarePresenterStore(otherOrgFixtures())
      const service = createCarePresenterService(store, () => now)
      const started = await service.start({
        orgId: PRESENTER_ORG,
        presenterUserId: PRESENTER_USER,
        patientSlug: slug24('patone'),
        visitSlug: slug24('visitone'),
      })
      if (started.kind !== 'ok') throw new Error('start failed')
      now = new Date(now.getTime() + CARE_PRESENTER_STALE_AFTER_MS + 1)
      // Acting in org 99 finalizes the org 3 session that nobody is tending.
      const done = await service.sweep({ orgId: 99, userId: PRESENTER_USER })
      expect(done).toHaveLength(1)
      expect(done[0]).toMatchObject({
        sessionId: started.sessionId,
        orgId: PRESENTER_ORG,
        endReason: 'unknown',
      })
    })

    it("does not touch another user's open session in another org", async () => {
      let now = new Date('2026-03-10T16:00:00Z')
      const store = createMemoryCarePresenterStore(otherOrgFixtures())
      const service = createCarePresenterService(store, () => now)
      await service.start({
        orgId: PRESENTER_ORG,
        presenterUserId: PRESENTER_USER,
        patientSlug: slug24('patone'),
        visitSlug: slug24('visitone'),
      })
      now = new Date(now.getTime() + CARE_PRESENTER_STALE_AFTER_MS + 1)
      expect(await service.sweep({ orgId: 99, userId: 4 })).toHaveLength(0)
    })
  })

  it('discards a session that could not be audited, so the next start is not a conflict', async () => {
    const { service, base, start } = setup()
    const { session } = await start()
    await service.discard({ ...base, slug: session.slug })
    expect(await service.findActive(base)).toBeNull()
    expect((await start()).session.slug).not.toBe(session.slug)
  })

  it('keeps shown screens in command order with unique sequence numbers when commands overlap', async () => {
    const { service, base, start, store } = setup()
    const { session } = await start()
    const common = {
      ...base,
      slug: session.slug,
      kind: 'shown' as const,
      readiness: 'ready' as const,
      isTestScreen: true,
    }
    await Promise.all(
      ['test-a', 'test-b', 'test-c'].map((screenKey) =>
        service.recordScreen({ ...common, screenKey }),
      ),
    )
    expect(store.screens.map((s) => s.seq)).toEqual([1, 2, 3])
    expect(store.screens.filter((s) => s.hiddenAt == null)).toHaveLength(1)
  })

  it('refuses to record a screen on an ended session', async () => {
    const { service, base, start } = setup()
    const { session } = await start()
    await service.end({ ...base, slug: session.slug, reason: 'provider_end' })
    expect(
      await service.recordScreen({
        ...base,
        slug: session.slug,
        kind: 'shown',
        screenKey: 'test-a',
        readiness: 'ready',
        isTestScreen: true,
      }),
    ).toEqual({ kind: 'not_active' })
  })

  it('ends an open session once when acting-as no longer matches, and leaves an ended one alone', async () => {
    const { service, store, base, start } = setup()
    const started = await service.start({
      ...base,
      patientSlug: slug24('patone'),
      visitSlug: slug24('visitone'),
      actingAsUserId: 77,
    })
    if (started.kind !== 'ok') throw new Error('start failed')
    expect(started.session.actingAs).toEqual({
      slug: slug24('actas'),
      displayName: 'Ada Target',
    })
    expect(store.sessions[0]?.actingAsUserId).toBe(77)
    const mismatch = await service.resume({
      ...base,
      slug: started.session.slug,
      actingAsUserId: null,
    })
    expect(mismatch.kind).toBe('acting_as_mismatch')
    if (mismatch.kind !== 'acting_as_mismatch') return
    expect(mismatch.finalized?.actingAsUserId).toBe(77)
    expect(mismatch.finalized?.endReason).toBe('acting_as_change')
    const again = await service.resume({
      ...base,
      slug: started.session.slug,
      actingAsUserId: null,
    })
    expect(again.kind).toBe('ok')
    expect(store.sessions.filter((row) => row.endReason === 'acting_as_change')).toHaveLength(1)

    const plain = await start()
    const beat = await service.heartbeat({
      ...base,
      slug: plain.session.slug,
      actingAsUserId: 77,
    })
    expect(beat.kind).toBe('acting_as_mismatch')
    await service.end({ ...base, slug: plain.session.slug, reason: 'provider_end' })
    const afterEnd = await service.heartbeat({
      ...base,
      slug: plain.session.slug,
      actingAsUserId: null,
    })
    expect(afterEnd.kind).toBe('ok')
  })

  it('lets only one of two mismatched commands win the end', async () => {
    const { service, store, base, start } = setup()
    const started = await start()
    const [a, b] = await Promise.all([
      service.heartbeat({ ...base, slug: started.session.slug, actingAsUserId: 77 }),
      service.recordScreen({
        ...base,
        slug: started.session.slug,
        actingAsUserId: 77,
        kind: 'shown',
        screenKey: 'test-a',
        readiness: 'ready',
        isTestScreen: true,
      }),
    ])
    const won = [a, b].filter((row) => row.kind === 'acting_as_mismatch' && row.finalized != null)
    expect(won).toHaveLength(1)
    expect(store.sessions[0]?.endReason).toBe('acting_as_change')
  })
})
