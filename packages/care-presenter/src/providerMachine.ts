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
  /** Seq of the render last sent. A wall report matches only when this agrees (AC-09, AC-21). */
  renderSeq: number
  /** True while the provider is on a different patient: the wall stays on the welcome screen. */
  held: boolean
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
    renderSeq: 0,
    held: false,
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
  /** Underlying screen data changed. Re-renders in place when that screen is live (AC-09, C14). */
  | { type: 'screenDataChanged'; screenKey: string; now: number }
  /** The provider opened a different patient. The wall leaves that patient's content (AC-42). */
  | { type: 'holdWall'; now: number }
  /** The provider returned to the session's patient. */
  | { type: 'releaseWall'; now: number }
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
  /** Close the open shown-screens row so time the wall was not live is not counted. */
  | { type: 'recordHidden' }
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
    state: {
      ...state,
      phase: 'ended',
      endReason: reason,
      inactivityWarning: false,
      held: false,
    },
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
  // A hold means the welcome screen, even though the provider's chosen screen is still remembered.
  if (state.held) return [{ type: 'sendPair' }, { type: 'sendNeutral' }]
  return state.phase === 'live'
    ? [{ type: 'sendPair' }, { type: 'sendRender' }]
    : [{ type: 'sendPair' }]
}

function noteAdoption(state: ProviderState, event: ProviderEvent): ProviderState {
  if (
    state.adoptionPending &&
    (event.type === 'wallHello' || event.type === 'wallState' || event.type === 'wallClosed')
  ) {
    return { ...state, adoptionPending: false }
  }
  return state
}

function onSessionStarted(
  _state: ProviderState,
  event: Extract<ProviderEvent, { type: 'sessionStarted' }>,
): ProviderStep {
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
}

function onSessionRestored(
  state: ProviderState,
  event: Extract<ProviderEvent, { type: 'sessionRestored' }>,
): ProviderStep {
  const phase = event.liveScreenKey == null ? 'paired' : 'live'
  return {
    state: {
      ...initialProviderState(event.now),
      phase,
      nonce: event.nonce,
      marker: event.marker,
      liveScreenKey: event.liveScreenKey,
      lastWallContactAt: event.now,
      pairedSince: event.now,
      adoptionPending: true,
    },
    effects: syncWall({ ...state, phase }),
  }
}

function onWallHello(
  state: ProviderState,
  event: Extract<ProviderEvent, { type: 'wallHello' }>,
): ProviderStep {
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
    return { state: next, effects: resumeLive(state, next) }
  }
  if (state.phase === 'paired' || state.phase === 'live') {
    const next = { ...state, lastWallContactAt: event.now }
    return { state: next, effects: syncWall(next) }
  }
  return noop(state)
}

function onWallState(
  state: ProviderState,
  event: Extract<ProviderEvent, { type: 'wallState' }>,
): ProviderStep {
  if (!event.paired) {
    return onWallHello(state, { type: 'wallHello', now: event.now })
  }
  if (!isOpen(state.phase) || state.phase === 'waiting') return noop(state)
  let next: ProviderState = {
    ...state,
    wallShowing: event.showing,
    lastWallContactAt: event.now,
  }
  const wasDisconnected = next.phase === 'disconnected'
  if (wasDisconnected) next = recover(next, event.now)
  const effects: ProviderEffect[] = [{ type: 'sendAck' }]
  // A reconnect while the provider is on another patient is still the welcome screen. Recording
  // here would open a shown-screens row for a screen the wall is not drawing.
  if (wasDisconnected && !next.held && next.phase === 'live' && next.liveScreenKey != null) {
    effects.push({ type: 'recordScreen', screenKey: next.liveScreenKey })
  }
  const showing = event.showing
  if (next.held) {
    if (showing.kind === 'live') effects.push({ type: 'sendNeutral' })
  } else if (next.phase === 'live') {
    const matches =
      showing.kind === 'live' &&
      showing.screenKey === next.liveScreenKey &&
      showing.seq === next.renderSeq
    if (!matches) effects.push({ type: 'sendRender' })
  } else if (next.phase === 'paired' && showing.kind === 'live') {
    effects.push({ type: 'sendNeutral' })
  }
  return { state: next, effects }
}

/** Pair (and render, when live) a wall that just came back, and start a new shown-screens row. */
function resumeLive(before: ProviderState, next: ProviderState): ProviderEffect[] {
  const effects = syncWall(next)
  if (
    !next.held &&
    before.phase === 'disconnected' &&
    next.phase === 'live' &&
    next.liveScreenKey != null
  ) {
    effects.push({ type: 'recordScreen', screenKey: next.liveScreenKey })
  }
  return effects
}

function onWallClosed(
  state: ProviderState,
  event: Extract<ProviderEvent, { type: 'wallClosed' }>,
): ProviderStep {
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
      effects: state.phase === 'live' ? [{ type: 'recordHidden' }] : [],
    }
  }
  return noop(state)
}

function onShow(
  state: ProviderState,
  event: Extract<ProviderEvent, { type: 'show' }>,
): ProviderStep {
  if (state.held) return noop(state)
  if (state.phase !== 'paired' && state.phase !== 'live') return noop(state)
  const touched: ProviderState = {
    ...state,
    lastActivityAt: event.now,
    inactivityWarning: false,
  }
  if (state.liveScreenKey === event.screenKey && state.phase === 'live') {
    return noop(touched)
  }
  return {
    state: {
      ...touched,
      phase: 'live',
      liveScreenKey: event.screenKey,
      renderSeq: state.renderSeq + 1,
    },
    effects: [{ type: 'sendRender' }, { type: 'recordScreen', screenKey: event.screenKey }],
  }
}

function onScreenDataChanged(
  state: ProviderState,
  event: Extract<ProviderEvent, { type: 'screenDataChanged' }>,
): ProviderStep {
  if (state.held || state.phase !== 'live' || state.liveScreenKey !== event.screenKey) {
    return noop(state)
  }
  return {
    state: { ...state, renderSeq: state.renderSeq + 1 },
    effects: [{ type: 'sendRender' }],
  }
}

function onHoldWall(state: ProviderState): ProviderStep {
  if (state.held || !isOpen(state.phase)) return noop(state)
  const effects: ProviderEffect[] = [{ type: 'sendNeutral' }]
  if (state.phase === 'live') effects.push({ type: 'recordHidden' })
  return { state: { ...state, held: true }, effects }
}

function onReleaseWall(state: ProviderState): ProviderStep {
  if (!state.held) return noop(state)
  const next: ProviderState = { ...state, held: false }
  if (state.phase === 'live' && state.liveScreenKey != null) {
    return {
      state: { ...next, renderSeq: state.renderSeq + 1 },
      effects: [{ type: 'sendRender' }, { type: 'recordScreen', screenKey: state.liveScreenKey }],
    }
  }
  if (state.phase === 'paired' || state.phase === 'disconnected') {
    return { state: next, effects: [{ type: 'sendPair' }] }
  }
  return { state: next, effects: [] }
}

function onActivity(
  state: ProviderState,
  event: Extract<ProviderEvent, { type: 'activity' }>,
): ProviderStep {
  if (!isOpen(state.phase)) return noop(state)
  return noop({ ...state, lastActivityAt: event.now, inactivityWarning: false })
}

function onEnd(state: ProviderState, event: Extract<ProviderEvent, { type: 'end' }>): ProviderStep {
  return endStep(state, event.reason)
}

function onTick(
  state: ProviderState,
  event: Extract<ProviderEvent, { type: 'tick' }>,
): ProviderStep {
  return tick(state, event.now)
}

const HANDLERS = {
  sessionStarted: onSessionStarted,
  sessionRestored: onSessionRestored,
  wallHello: onWallHello,
  wallState: onWallState,
  wallClosed: onWallClosed,
  show: onShow,
  screenDataChanged: onScreenDataChanged,
  holdWall: (state, _event) => onHoldWall(state),
  releaseWall: (state, _event) => onReleaseWall(state),
  activity: onActivity,
  tick: onTick,
  end: onEnd,
} satisfies {
  [K in ProviderEvent['type']]: (
    state: ProviderState,
    event: Extract<ProviderEvent, { type: K }>,
  ) => ProviderStep
}

/**
 * Pure provider-side session machine. The clock is an argument, never read, so every timer rule
 * is testable (R10.7). Effects are instructions for the host; the machine performs no I/O.
 */
export function reduceProvider(state: ProviderState, event: ProviderEvent): ProviderStep {
  const current = noteAdoption(state, event)
  switch (event.type) {
    case 'sessionStarted':
      return HANDLERS.sessionStarted(current, event)
    case 'sessionRestored':
      return HANDLERS.sessionRestored(current, event)
    case 'wallHello':
      return HANDLERS.wallHello(current, event)
    case 'wallState':
      return HANDLERS.wallState(current, event)
    case 'wallClosed':
      return HANDLERS.wallClosed(current, event)
    case 'show':
      return HANDLERS.show(current, event)
    case 'screenDataChanged':
      return HANDLERS.screenDataChanged(current, event)
    case 'holdWall':
      return HANDLERS.holdWall(current, event)
    case 'releaseWall':
      return HANDLERS.releaseWall(current, event)
    case 'activity':
      return HANDLERS.activity(current, event)
    case 'tick':
      return HANDLERS.tick(current, event)
    case 'end':
      return HANDLERS.end(current, event)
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
  if (state.adoptionPending) return endStep(state, 'wall_closed')
  const disconnected: ProviderState = {
    ...state,
    phase: 'disconnected',
    cause: 'lost',
    resumePhase: state.phase === 'live' ? 'live' : 'paired',
    disconnectedSince: lostAt,
    wallShowing: null,
  }
  const hidden: ProviderEffect[] = state.phase === 'live' ? [{ type: 'recordHidden' }] : []
  if (now - lostAt >= PRESENTER_TIMERS.recoveryMs) {
    const ended = endStep(disconnected, 'disconnect_timeout')
    return { state: ended.state, effects: [...hidden, ...ended.effects] }
  }
  return { state: disconnected, effects: hidden }
}
