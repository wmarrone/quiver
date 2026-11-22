import type { CarePresenterEndReason, PresenterWallShowing } from '@quiver/types'
import { PRESENTER_TIMERS } from './timers'

/** Spec section 6. `ended` also covers a start that was blocked, closed, or cancelled. */
export type ProviderPhase = 'not_started' | 'waiting' | 'paired' | 'live' | 'disconnected' | 'ended'

export type DisconnectCause =
  /** Both windows still exist and lost contact (for example a socket drop): AC-59. */
  | 'lost'
  /** The wall window was closed by hand: AC-47 governs, not AC-59. */
  | 'wall_closed'

export interface ProviderState {
  phase: ProviderPhase
  nonce: string | null
  marker: string | null
  /** The screen the provider has made live. */
  liveScreenKey: string | null
  /** What the wall last reported it is actually showing (AC-21). */
  wallShowing: PresenterWallShowing | null
  lastWallContactAt: number | null
  /** When the session began waiting for its display, so a display that never connects times out. */
  waitingSince: number | null
  pairedSince: number | null
  /**
   * True after a provider reload until the wall speaks. A reloaded provider has no window reference
   * and no click to open one, so it waits for the wall's next message; if none comes within the
   * grace, the wall window is gone (AC-47), not merely out of contact (AC-59).
   */
  adoptionPending: boolean
  lastActivityAt: number
  inactivityWarning: boolean
  resumePhase: 'paired' | 'live' | null
  disconnectedSince: number | null
  cause: DisconnectCause | null
  endReason: CarePresenterEndReason | null
}

export function initialProviderState(now: number): ProviderState {
  return {
    phase: 'not_started',
    nonce: null,
    marker: null,
    liveScreenKey: null,
    wallShowing: null,
    lastWallContactAt: null,
    waitingSince: null,
    pairedSince: null,
    adoptionPending: false,
    lastActivityAt: now,
    inactivityWarning: false,
    resumePhase: null,
    disconnectedSince: null,
    cause: null,
    endReason: null,
  }
}

export type ProviderEvent =
  | { type: 'sessionStarted'; nonce: string; marker: string; now: number }
  /** Provider page reloaded within the grace and the server resumed the same session (AC-60). */
  | {
      type: 'sessionRestored'
      nonce: string
      marker: string
      liveScreenKey: string | null
      now: number
    }
  /** The wall opened, reloaded, or was re-paired by hand. */
  | { type: 'wallHello'; now: number }
  /** `paired` is true when the wall reports our nonce. */
  | { type: 'wallState'; showing: PresenterWallShowing; paired: boolean; now: number }
  /** The wall said goodbye, or the provider saw the window is closed. */
  | { type: 'wallClosed'; now: number }
  | { type: 'show'; screenKey: string; now: number }
  | { type: 'activity'; now: number }
  | { type: 'tick'; now: number }
  | { type: 'end'; reason: CarePresenterEndReason; now: number }

export type ProviderEffect =
  | { type: 'sendPair' }
  | { type: 'sendRender' }
  | { type: 'sendNeutral' }
  | { type: 'sendAck' }
  /** Append to the shown-screens record. */
  | { type: 'recordScreen'; screenKey: string }
  | { type: 'endSession'; reason: CarePresenterEndReason; closeWall: boolean }

export interface ProviderStep {
  state: ProviderState
  effects: ProviderEffect[]
}

const noop = (state: ProviderState): ProviderStep => ({ state, effects: [] })

function isOpen(phase: ProviderPhase): boolean {
  return phase === 'waiting' || phase === 'paired' || phase === 'live' || phase === 'disconnected'
}

function endStep(state: ProviderState, reason: CarePresenterEndReason): ProviderStep {
  if (!isOpen(state.phase)) return noop(state)
  return {
    state: { ...state, phase: 'ended', endReason: reason, inactivityWarning: false },
    effects: [
      {
        type: 'endSession',
        reason,
        // A display that never connected is closed too: there is nothing on it worth keeping.
        closeWall: reason === 'provider_close' || reason === 'pairing_timeout',
      },
    ],
  }
}

/** Recover from a disconnect (reconnect, or the wall was re-paired during the grace). */
function recover(state: ProviderState, now: number): ProviderState {
  const phase = state.resumePhase ?? 'paired'
  return {
    ...state,
    phase,
    cause: null,
    resumePhase: null,
    disconnectedSince: null,
    lastWallContactAt: now,
  }
}

/** Effects that bring a (re)appearing wall in step with the provider (AC-36, AC-58). */
function syncWall(state: ProviderState): ProviderEffect[] {
  return state.phase === 'live'
    ? [{ type: 'sendPair' }, { type: 'sendRender' }]
    : [{ type: 'sendPair' }]
}

/**
 * Pure provider-side session machine. The clock is an argument, never read, so every timer rule
 * is testable (R10.7). Effects are instructions for the host; the machine performs no I/O.
 */
export function reduceProvider(state: ProviderState, event: ProviderEvent): ProviderStep {
  // Anything from the wall means it is still there, so a restored session has found its window.
  if (
    state.adoptionPending &&
    (event.type === 'wallHello' || event.type === 'wallState' || event.type === 'wallClosed')
  ) {
    state = { ...state, adoptionPending: false }
  }
  switch (event.type) {
    case 'sessionStarted':
      return {
        state: {
          ...initialProviderState(event.now),
          phase: 'waiting',
          nonce: event.nonce,
          marker: event.marker,
          waitingSince: event.now,
        },
        effects: [],
      }
    case 'sessionRestored':
      return {
        state: {
          ...initialProviderState(event.now),
          phase: event.liveScreenKey == null ? 'paired' : 'live',
          nonce: event.nonce,
          marker: event.marker,
          liveScreenKey: event.liveScreenKey,
          lastWallContactAt: event.now,
          pairedSince: event.now,
          adoptionPending: true,
        },
        effects: syncWall({
          ...state,
          phase: event.liveScreenKey == null ? 'paired' : 'live',
        }),
      }
    case 'wallHello': {
      if (state.phase === 'waiting') {
        const next: ProviderState = {
          ...state,
          phase: 'paired',
          pairedSince: event.now,
          lastWallContactAt: event.now,
        }
        return { state: next, effects: [{ type: 'sendPair' }] }
      }
      if (state.phase === 'disconnected') {
        const next = recover(state, event.now)
        return { state: next, effects: syncWall(next) }
      }
      if (state.phase === 'paired' || state.phase === 'live') {
        const next = { ...state, lastWallContactAt: event.now }
        return { state: next, effects: syncWall(next) }
      }
      return noop(state)
    }
    case 'wallState': {
      if (!event.paired) {
        // An unpaired wall is a wall that just opened (or dropped its pairing): treat it as hello.
        return reduceProvider(state, { type: 'wallHello', now: event.now })
      }
      if (!isOpen(state.phase) || state.phase === 'waiting') return noop(state)
      let next: ProviderState = {
        ...state,
        wallShowing: event.showing,
        lastWallContactAt: event.now,
      }
      if (next.phase === 'disconnected') next = recover(next, event.now)
      const effects: ProviderEffect[] = [{ type: 'sendAck' }]
      const showing = event.showing
      if (next.phase === 'live') {
        const matches = showing.kind === 'live' && showing.screenKey === next.liveScreenKey
        if (!matches) effects.push({ type: 'sendRender' })
      } else if (next.phase === 'paired' && showing.kind === 'live') {
        effects.push({ type: 'sendNeutral' })
      }
      return { state: next, effects }
    }
    case 'wallClosed': {
      if (state.phase === 'waiting') return endStep(state, 'wall_closed')
      if (state.phase === 'paired' || state.phase === 'live') {
        return {
          state: {
            ...state,
            phase: 'disconnected',
            cause: 'wall_closed',
            resumePhase: state.phase,
            disconnectedSince: event.now,
            wallShowing: null,
          },
          effects: [],
        }
      }
      return noop(state)
    }
    case 'show': {
      if (state.phase !== 'paired' && state.phase !== 'live') return noop(state)
      const touched: ProviderState = {
        ...state,
        lastActivityAt: event.now,
        inactivityWarning: false,
      }
      if (state.liveScreenKey === event.screenKey && state.phase === 'live') {
        // AC-30: repeating the command on the live screen does nothing.
        return noop(touched)
      }
      return {
        state: { ...touched, phase: 'live', liveScreenKey: event.screenKey },
        effects: [{ type: 'sendRender' }, { type: 'recordScreen', screenKey: event.screenKey }],
      }
    }
    case 'activity':
      if (!isOpen(state.phase)) return noop(state)
      return noop({ ...state, lastActivityAt: event.now, inactivityWarning: false })
    case 'end':
      return endStep(state, event.reason)
    case 'tick':
      return tick(state, event.now)
    default: {
      const exhaustive: never = event
      return exhaustive
    }
  }
}

function tick(state: ProviderState, now: number): ProviderStep {
  if (state.phase === 'waiting') {
    if (state.waitingSince != null && now - state.waitingSince >= PRESENTER_TIMERS.waitingMs) {
      return endStep(state, 'pairing_timeout')
    }
    return noop(state)
  }
  if (state.phase === 'paired') {
    if (state.pairedSince != null && now - state.pairedSince >= PRESENTER_TIMERS.pairedIdleMs) {
      return endStep(state, 'paired_idle_timeout')
    }
    return checkContact(state, now)
  }
  if (state.phase === 'live') {
    const idle = now - state.lastActivityAt
    if (idle >= PRESENTER_TIMERS.inactivityMs) return endStep(state, 'inactivity_timeout')
    const warn = idle >= PRESENTER_TIMERS.inactivityMs - PRESENTER_TIMERS.inactivityWarningLeadMs
    return checkContact({ ...state, inactivityWarning: warn }, now)
  }
  if (state.phase === 'disconnected' && state.disconnectedSince != null) {
    const elapsed = now - state.disconnectedSince
    if (state.cause === 'wall_closed') {
      return elapsed >= PRESENTER_TIMERS.graceMs ? endStep(state, 'wall_closed') : noop(state)
    }
    return elapsed >= PRESENTER_TIMERS.recoveryMs
      ? endStep(state, 'disconnect_timeout')
      : noop(state)
  }
  return noop(state)
}

/** Lost contact while both windows exist (AC-56): shown after the grace, ends after 5 minutes. */
function checkContact(state: ProviderState, now: number): ProviderStep {
  if (state.lastWallContactAt == null) return noop(state)
  if (now - state.lastWallContactAt < PRESENTER_TIMERS.graceMs) return noop(state)
  const lostAt = state.lastWallContactAt
  // A restored session whose wall never answered: the window was closed (AC-47), not out of contact.
  if (state.adoptionPending) return endStep(state, 'wall_closed')
  const disconnected: ProviderState = {
    ...state,
    phase: 'disconnected',
    cause: 'lost',
    resumePhase: state.phase === 'live' ? 'live' : 'paired',
    disconnectedSince: lostAt,
    wallShowing: null,
  }
  if (now - lostAt >= PRESENTER_TIMERS.recoveryMs)
    return endStep(disconnected, 'disconnect_timeout')
  return noop(disconnected)
}
