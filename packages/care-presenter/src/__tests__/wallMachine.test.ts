import { describe, expect, it } from 'vitest'
import {
  INITIAL_WALL_STATE,
  reduceWall,
  shouldShowPairingMarker,
  wallShowing,
  type WallEvent,
  type WallState,
} from '../wallMachine'
import { PRESENTER_TIMERS as T } from '../timers'

const NONCE = 'abcdefghijklmnop1234'
const OTHER = 'zzzzzzzzzzzzzzzz9999'
const label = { givenName: 'Test', familyName: 'Patient', dateOfBirth: '1950-01-02' }
const t0 = 5_000

function apply(events: WallEvent[], from: WallState = INITIAL_WALL_STATE): WallState {
  return events.reduce(reduceWall, from)
}
const pair = (nonce = NONCE, now = t0): WallEvent => ({ type: 'pair', nonce, marker: 'K7', now })
const render = (now = t0, screenKey = 'test-a'): Extract<WallEvent, { type: 'render' }> => ({
  type: 'render',
  nonce: NONCE,
  seq: 1,
  screenKey,
  viewModel: { readiness: 'ready' },
  label,
  now,
})

describe('wall pairing', () => {
  it('shows the marker on the neutral screen until the first screen goes live (AC-15, Flo-14)', () => {
    const paired = apply([pair()])
    expect(shouldShowPairingMarker(paired)).toBe(true)
    const live = apply([render()], paired)
    expect(shouldShowPairingMarker(live)).toBe(false)
    const neutralAgain = apply([{ type: 'neutral', nonce: NONCE }], live)
    expect(shouldShowPairingMarker(neutralAgain)).toBe(false)
  })

  it('ignores commands before it is paired and from a different pairing (AC-52)', () => {
    expect(apply([render()])).toBe(INITIAL_WALL_STATE)
    const paired = apply([pair()])
    const spoofed = apply([{ ...render(), nonce: OTHER }], paired)
    expect(spoofed.content.kind).toBe('neutral')
  })

  it('is paired to one session at a time (AC-17)', () => {
    const paired = apply([pair(), render(t0 + 1)])
    const takeover = apply([pair(OTHER, t0 + 2)], paired)
    expect(takeover.nonce).toBe(NONCE)
    expect(takeover.content.kind).toBe('live')
  })

  it('accepts a fresh pairing once the old one has lost contact', () => {
    const lost = apply([{ type: 'tick', now: t0 + T.graceMs }], apply([pair(), render()]))
    const repaired = apply([pair(OTHER, t0 + T.graceMs + 1)], lost)
    expect(repaired.nonce).toBe(OTHER)
    expect(repaired.content.kind).toBe('neutral')
    expect(shouldShowPairingMarker(repaired)).toBe(true)
  })
})

describe('wall fails to neutral (BR-4, AC-57, AC-77)', () => {
  it('drops patient content after the 10 second grace without contact', () => {
    const live = apply([pair(), render()])
    expect(apply([{ type: 'tick', now: t0 + T.graceMs - 1 }], live).content.kind).toBe('live')
    const lost = apply([{ type: 'tick', now: t0 + T.graceMs }], live)
    expect(lost.content).toEqual({ kind: 'neutral' })
    expect(JSON.stringify(lost)).not.toContain('Patient')
  })

  it('acks keep the wall live', () => {
    const live = apply([pair(), render()])
    const kept = apply(
      [
        { type: 'ack', nonce: NONCE, now: t0 + 9000 },
        { type: 'tick', now: t0 + 15_000 },
      ],
      live,
    )
    expect(kept.content.kind).toBe('live')
  })

  it('unpairs completely after 5 minutes without contact', () => {
    const live = apply([pair(), render()])
    expect(apply([{ type: 'tick', now: t0 + T.recoveryMs }], live)).toEqual(INITIAL_WALL_STATE)
  })

  it('goes neutral when a screen fails to load', () => {
    expect(apply([{ type: 'screenFailed' }], apply([pair(), render()])).content.kind).toBe(
      'neutral',
    )
  })

  it('End clears the label and view model from memory and unpairs (AC-45, AC-79)', () => {
    const ended = apply([{ type: 'end', nonce: NONCE }], apply([pair(), render()]))
    expect(ended).toEqual(INITIAL_WALL_STATE)
    expect(wallShowing(ended)).toEqual({ kind: 'neutral' })
  })

  it('a stale End from another pairing does not clear the wall', () => {
    const live = apply([pair(), render()])
    expect(apply([{ type: 'end', nonce: OTHER }], live).content.kind).toBe('live')
  })
})
