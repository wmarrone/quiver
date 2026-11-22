import { describe, expect, it } from 'vitest'
import {
  initialProviderState,
  reduceProvider,
  type ProviderEffect,
  type ProviderEvent,
  type ProviderState,
} from '../providerMachine'
import { PRESENTER_TIMERS as T } from '../timers'

const NONCE = 'abcdefghijklmnop1234'
const t0 = 1_000_000

function run(events: ProviderEvent[], from?: ProviderState) {
  let state = from ?? initialProviderState(t0)
  const effects: ProviderEffect[] = []
  for (const e of events) {
    const step = reduceProvider(state, e)
    state = step.state
    effects.push(...step.effects)
  }
  return { state, effects }
}

const started = (): ProviderEvent[] => [
  { type: 'sessionStarted', nonce: NONCE, marker: 'K7', now: t0 },
  { type: 'wallHello', now: t0 },
]
const live = (): ProviderEvent[] => [...started(), { type: 'show', screenKey: 'test-a', now: t0 }]

describe('provider session lifecycle (spec section 6)', () => {
  it('waits for the patient window, then pairs when it opens', () => {
    const waiting = run([{ type: 'sessionStarted', nonce: NONCE, marker: 'K7', now: t0 }])
    expect(waiting.state.phase).toBe('waiting')
    const paired = run([{ type: 'wallHello', now: t0 }], waiting.state)
    expect(paired.state.phase).toBe('paired')
    expect(paired.effects).toContainEqual({ type: 'sendPair' })
  })

  it('gives up on a display that never connects, and closes it (spec section 6)', () => {
    const waiting = run([{ type: 'sessionStarted', nonce: NONCE, marker: 'K7', now: t0 }])
    const early = run([{ type: 'tick', now: t0 + T.waitingMs - 1 }], waiting.state)
    expect(early.state.phase).toBe('waiting')
    const late = run([{ type: 'tick', now: t0 + T.waitingMs }], waiting.state)
    expect(late.state.phase).toBe('ended')
    expect(late.state.endReason).toBe('pairing_timeout')
    expect(late.effects).toContainEqual({
      type: 'endSession',
      reason: 'pairing_timeout',
      closeWall: true,
    })
  })

  it('does not time out once the display has connected', () => {
    const paired = run(started())
    const r = run([{ type: 'tick', now: t0 + T.waitingMs + 1 }], paired.state)
    expect(r.state.phase).not.toBe('ended')
  })

  it('shows a screen, records it once, and repeating the command does nothing (AC-30)', () => {
    const first = run([...started(), { type: 'show', screenKey: 'test-a', now: t0 + 10 }])
    expect(first.state.phase).toBe('live')
    expect(first.effects.filter((e) => e.type === 'recordScreen')).toHaveLength(1)
    const again = run([{ type: 'show', screenKey: 'test-a', now: t0 + 20 }], first.state)
    expect(again.effects).toEqual([])
  })

  it('cannot show anything before the window is paired', () => {
    const r = run([
      { type: 'sessionStarted', nonce: NONCE, marker: 'K7', now: t0 },
      { type: 'show', screenKey: 'test-a', now: t0 },
    ])
    expect(r.state.phase).toBe('waiting')
    expect(r.effects).toEqual([])
  })

  it('reflects what the wall actually reports, not the last command (AC-21)', () => {
    const r = run([
      ...live(),
      { type: 'wallState', showing: { kind: 'neutral' }, paired: true, now: t0 + 2000 },
    ])
    expect(r.state.wallShowing).toEqual({ kind: 'neutral' })
    // The wall is out of step, so the provider pushes the live screen again.
    expect(r.effects).toContainEqual({ type: 'sendRender' })
  })

  it('ends on End and asks the host to close the wall only for Close', () => {
    const end = run([...live(), { type: 'end', reason: 'provider_end', now: t0 + 5 }])
    expect(end.state.phase).toBe('ended')
    expect(end.effects).toContainEqual({
      type: 'endSession',
      reason: 'provider_end',
      closeWall: false,
    })
    const close = run([...live(), { type: 'end', reason: 'provider_close', now: t0 + 5 }])
    expect(close.effects).toContainEqual({
      type: 'endSession',
      reason: 'provider_close',
      closeWall: true,
    })
  })

  it('ending twice is a no-op, so no session is ended or audited twice', () => {
    const ended = run([...live(), { type: 'end', reason: 'provider_end', now: t0 + 5 }])
    const again = run([{ type: 'end', reason: 'logout', now: t0 + 6 }], ended.state)
    expect(again.effects).toEqual([])
    expect(again.state.endReason).toBe('provider_end')
  })

  it('a blocked start (wall closed while waiting) ends the session', () => {
    const r = run([
      { type: 'sessionStarted', nonce: NONCE, marker: 'K7', now: t0 },
      { type: 'wallClosed', now: t0 + 1 },
    ])
    expect(r.state.phase).toBe('ended')
  })
})

describe('inactivity and paired-idle limits (AC-54, AC-55)', () => {
  it('ends a paired session with nothing shown after 15 minutes', () => {
    const paired = run(started()).state
    const before = run(
      [{ type: 'tick', now: t0 + T.pairedIdleMs - 1 }],
      keepContact(paired, t0 + T.pairedIdleMs - 1),
    )
    expect(before.state.phase).toBe('paired')
    const at = run(
      [{ type: 'tick', now: t0 + T.pairedIdleMs }],
      keepContact(paired, t0 + T.pairedIdleMs),
    )
    expect(at.state.phase).toBe('ended')
    expect(at.state.endReason).toBe('paired_idle_timeout')
  })

  it('warns 2 minutes before the 60 minute inactivity end, and ends at 60', () => {
    const liveState = run(live()).state
    const warnAt = t0 + T.inactivityMs - T.inactivityWarningLeadMs
    const warned = run([{ type: 'tick', now: warnAt }], keepContact(liveState, warnAt))
    expect(warned.state.phase).toBe('live')
    expect(warned.state.inactivityWarning).toBe(true)
    const justBefore = run([{ type: 'tick', now: warnAt - 1 }], keepContact(liveState, warnAt - 1))
    expect(justBefore.state.inactivityWarning).toBe(false)
    const endAt = t0 + T.inactivityMs
    const ended = run([{ type: 'tick', now: endAt }], keepContact(liveState, endAt))
    expect(ended.state.endReason).toBe('inactivity_timeout')
  })

  it('one provider action keeps the session open and clears the warning', () => {
    const liveState = run(live()).state
    const warnAt = t0 + T.inactivityMs - T.inactivityWarningLeadMs
    const warned = run([{ type: 'tick', now: warnAt }], keepContact(liveState, warnAt)).state
    const kept = run([{ type: 'activity', now: warnAt + 1 }], warned).state
    expect(kept.inactivityWarning).toBe(false)
    const later = run(
      [{ type: 'tick', now: t0 + T.inactivityMs }],
      keepContact(kept, t0 + T.inactivityMs),
    )
    expect(later.state.phase).toBe('live')
  })
})

describe('loss of contact while both windows exist (AC-56 to AC-59)', () => {
  it('shows Display disconnected after the 10 second grace', () => {
    const liveState = run(live()).state
    const quiet = run([{ type: 'tick', now: t0 + T.graceMs - 1 }], liveState)
    expect(quiet.state.phase).toBe('live')
    const lost = run([{ type: 'tick', now: t0 + T.graceMs }], liveState)
    expect(lost.state.phase).toBe('disconnected')
    expect(lost.state.cause).toBe('lost')
    expect(quiet.effects).not.toContainEqual({ type: 'recordHidden' })
    expect(lost.effects).toEqual([{ type: 'recordHidden' }])
  })

  it('restores the live screen when contact returns within 5 minutes (AC-58)', () => {
    const lost = run([{ type: 'tick', now: t0 + T.graceMs }], run(live()).state).state
    const back = run(
      [{ type: 'wallState', showing: { kind: 'neutral' }, paired: true, now: t0 + 60_000 }],
      lost,
    )
    expect(back.state.phase).toBe('live')
    expect(back.effects).toContainEqual({ type: 'sendRender' })
  })

  it('returns to Paired, not Live, when nothing had been shown (Flo-9)', () => {
    const lost = run([{ type: 'tick', now: t0 + T.graceMs }], run(started()).state).state
    expect(lost.phase).toBe('disconnected')
    const back = run(
      [{ type: 'wallState', showing: { kind: 'neutral' }, paired: true, now: t0 + 30_000 }],
      lost,
    )
    expect(back.state.phase).toBe('paired')
  })

  it('ends if contact is not restored within 5 minutes (AC-59)', () => {
    const liveState = run(live()).state
    const lost = run([{ type: 'tick', now: t0 + T.graceMs }], liveState).state
    const stillOpen = run([{ type: 'tick', now: t0 + T.recoveryMs - 1 }], lost)
    expect(stillOpen.state.phase).toBe('disconnected')
    const ended = run([{ type: 'tick', now: t0 + T.recoveryMs }], lost)
    expect(ended.state.endReason).toBe('disconnect_timeout')
  })

  it('counts the 5 minutes from when contact was lost, even if the tick runs late', () => {
    const r = run([{ type: 'tick', now: t0 + T.recoveryMs + 5000 }], run(live()).state)
    expect(r.state.endReason).toBe('disconnect_timeout')
  })
})

describe('wall window closed by hand (AC-47)', () => {
  it('ends after the 10 second grace, not the 5 minute recovery', () => {
    const closed = run([...live(), { type: 'wallClosed', now: t0 + 100 }]).state
    expect(closed.cause).toBe('wall_closed')
    const within = run([{ type: 'tick', now: t0 + 100 + T.graceMs - 1 }], closed)
    expect(within.state.phase).toBe('disconnected')
    const after = run([{ type: 'tick', now: t0 + 100 + T.graceMs }], closed)
    expect(after.state.phase).toBe('ended')
    expect(after.state.endReason).toBe('wall_closed')
  })

  it('re-pairing a reopened wall within the grace restores the live screen', () => {
    const closed = run([...live(), { type: 'wallClosed', now: t0 + 100 }]).state
    const back = run([{ type: 'wallHello', now: t0 + 5000 }], closed)
    expect(back.state.phase).toBe('live')
    expect(back.effects).toEqual([
      { type: 'sendPair' },
      { type: 'sendRender' },
      { type: 'recordScreen', screenKey: 'test-a' },
    ])
  })
})

describe('provider page refresh (AC-60)', () => {
  it('restores a live session and pushes the live screen to the wall again', () => {
    const r = run([
      { type: 'sessionRestored', nonce: NONCE, marker: 'K7', liveScreenKey: 'test-b', now: t0 },
    ])
    expect(r.state.phase).toBe('live')
    expect(r.effects).toEqual([{ type: 'sendPair' }, { type: 'sendRender' }])
  })

  it('restores a paired session when nothing had been shown', () => {
    const r = run([
      { type: 'sessionRestored', nonce: NONCE, marker: 'K7', liveScreenKey: null, now: t0 },
    ])
    expect(r.state.phase).toBe('paired')
  })

  const restored = (): ProviderState =>
    run([{ type: 'sessionRestored', nonce: NONCE, marker: 'K7', liveScreenKey: 'test-a', now: t0 }])
      .state

  it('ends after the 10-second grace when no wall answers, as a closed window (AC-47, not AC-59)', () => {
    const before = run([{ type: 'tick', now: t0 + T.graceMs - 1 }], restored())
    expect(before.state.phase).toBe('live')
    const after = run([{ type: 'tick', now: t0 + T.graceMs }], restored())
    expect(after.state.phase).toBe('ended')
    expect(after.state.endReason).toBe('wall_closed')
  })

  it('keeps the session when the wall answers within the grace, and then allows 5 minutes of lost contact (AC-59)', () => {
    const heard = run(
      [
        {
          type: 'wallState',
          showing: { kind: 'live', screenKey: 'test-a', seq: 1 },
          paired: true,
          now: t0 + 2_000,
        },
        { type: 'tick', now: t0 + 2_000 + T.graceMs },
      ],
      restored(),
    )
    expect(heard.state.phase).toBe('disconnected')
    expect(heard.state.cause).toBe('lost')
    expect(heard.state.adoptionPending).toBe(false)
  })
})

describe('live updates and a held wall (AC-09, AC-42)', () => {
  it('re-sends the render when the wall reports a stale seq (AC-09)', () => {
    const shown = run(live())
    const stale = run(
      [
        {
          type: 'wallState',
          showing: { kind: 'live', screenKey: 'test-a', seq: shown.state.renderSeq - 1 },
          paired: true,
          now: t0 + 50,
        },
      ],
      shown.state,
    )
    expect(stale.effects).toContainEqual({ type: 'sendRender' })
    expect(stale.effects.some((e) => e.type === 'recordScreen')).toBe(false)
    const fresh = run(
      [
        {
          type: 'wallState',
          showing: { kind: 'live', screenKey: 'test-a', seq: shown.state.renderSeq },
          paired: true,
          now: t0 + 50,
        },
      ],
      shown.state,
    )
    expect(fresh.effects).not.toContainEqual({ type: 'sendRender' })
  })

  it('re-renders in place when screen data changes, without a new shown-screens row (AC-09)', () => {
    const shown = run(live())
    const updated = run(
      [{ type: 'screenDataChanged', screenKey: 'test-a', now: t0 + 20 }],
      shown.state,
    )
    expect(updated.effects).toEqual([{ type: 'sendRender' }])
    expect(updated.state.renderSeq).toBe(shown.state.renderSeq + 1)
  })

  it('hides the shown row when the wall closes or the provider opens another patient, and records again on return', () => {
    const shown = run(live()).state
    const closed = run([{ type: 'wallClosed', now: t0 + 10 }], shown)
    expect(closed.effects).toEqual([{ type: 'recordHidden' }])
    const held = run([{ type: 'holdWall', now: t0 + 10 }], shown)
    expect(held.effects).toEqual([{ type: 'sendNeutral' }, { type: 'recordHidden' }])
    expect(held.state.held).toBe(true)
    const back = run([{ type: 'releaseWall', now: t0 + 20 }], held.state)
    expect(back.effects).toContainEqual({ type: 'recordScreen', screenKey: 'test-a' })
    expect(back.state.held).toBe(false)
    const paired = run(started()).state
    expect(run([{ type: 'holdWall', now: t0 + 10 }], paired).effects).not.toContainEqual({
      type: 'recordHidden',
    })
    expect(run([{ type: 'releaseWall', now: t0 + 20 }], paired).effects).toEqual([])
  })

  it('keeps the welcome screen while another patient is open, including after a reconnect', () => {
    const shown = run(live()).state
    const held = run([{ type: 'holdWall', now: t0 + 10 }], shown).state
    const stillOnPatient = run(
      [
        {
          type: 'wallState',
          showing: { kind: 'live', screenKey: 'test-a', seq: held.renderSeq },
          paired: true,
          now: t0 + 20,
        },
      ],
      held,
    )
    expect(stillOnPatient.effects).toContainEqual({ type: 'sendNeutral' })
    expect(stillOnPatient.effects).not.toContainEqual({ type: 'sendRender' })
    expect(stillOnPatient.effects.some((e) => e.type === 'recordScreen')).toBe(false)

    const lost = run([{ type: 'tick', now: t0 + 20 + T.graceMs }], stillOnPatient.state).state
    const back = run([{ type: 'wallHello', now: t0 + 30_000 }], lost)
    expect(back.state.held).toBe(true)
    expect(back.effects).toEqual([{ type: 'sendPair' }, { type: 'sendNeutral' }])
    expect(back.effects.some((e) => e.type === 'recordScreen')).toBe(false)
  })
})

/** Keeps the wall in contact so a timer test isolates the rule under test. */
function keepContact(state: ProviderState, now: number): ProviderState {
  return { ...state, lastWallContactAt: now }
}
