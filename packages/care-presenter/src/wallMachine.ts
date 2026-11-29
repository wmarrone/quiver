import type { CarePresenterPatientLabel, PresenterWallShowing } from '@quiver/types'
import { PRESENTER_TIMERS } from './timers'

export type WallContent =
  | { kind: 'neutral' }
  | {
      kind: 'live'
      screenKey: string
      seq: number
      viewModel: Record<string, unknown>
      label: CarePresenterPatientLabel
    }

/**
 * Everything the wall window knows. It is in memory only (BR-7, AC-75) and holds no session,
 * patient, or visit identifier: only the pairing nonce and, while live, what to draw.
 */
export interface WallState {
  nonce: string | null
  marker: string | null
  content: WallContent
  /** The marker shows only before the first screen goes live (Flo-14). */
  everLive: boolean
  lastContactAt: number | null
  /** True once contact was lost past the grace (AC-57). A lost wall accepts a fresh pairing. */
  linkLost: boolean
}

export const INITIAL_WALL_STATE: WallState = {
  nonce: null,
  marker: null,
  content: { kind: 'neutral' },
  everLive: false,
  lastContactAt: null,
  linkLost: false,
}

export type WallEvent =
  | { type: 'pair'; nonce: string; marker: string; now: number }
  | {
      type: 'render'
      nonce: string
      seq: number
      screenKey: string
      viewModel: Record<string, unknown>
      label: CarePresenterPatientLabel
      now: number
    }
  | { type: 'neutral'; nonce: string }
  | { type: 'ack'; nonce: string; now: number }
  | { type: 'end'; nonce: string }
  | { type: 'tick'; now: number }
  /** A screen failed to load or was switched off (BR-4, AC-77). */
  | { type: 'screenFailed' }

/** Pure reducer for the wall window (R3.4, R10.6). */
export function reduceWall(state: WallState, event: WallEvent): WallState {
  switch (event.type) {
    case 'pair': {
      if (state.nonce != null && state.nonce !== event.nonce && !state.linkLost) {
        // AC-17, AC-52: a healthy pairing is never taken over.
        return state
      }
      if (state.nonce === event.nonce) {
        return { ...state, marker: event.marker, lastContactAt: event.now, linkLost: false }
      }
      return {
        ...INITIAL_WALL_STATE,
        nonce: event.nonce,
        marker: event.marker,
        lastContactAt: event.now,
      }
    }
    case 'render': {
      if (state.nonce == null || state.nonce !== event.nonce) return state
      return {
        ...state,
        content: {
          kind: 'live',
          screenKey: event.screenKey,
          seq: event.seq,
          viewModel: event.viewModel,
          label: event.label,
        },
        everLive: true,
        lastContactAt: event.now,
        linkLost: false,
      }
    }
    case 'neutral': {
      if (state.nonce == null || state.nonce !== event.nonce) return state
      return { ...state, content: { kind: 'neutral' } }
    }
    case 'ack': {
      if (state.nonce == null || state.nonce !== event.nonce) return state
      return { ...state, lastContactAt: event.now, linkLost: false }
    }
    case 'end': {
      if (state.nonce == null || state.nonce !== event.nonce) return state
      return INITIAL_WALL_STATE
    }
    case 'screenFailed':
      return state.content.kind === 'neutral' ? state : { ...state, content: { kind: 'neutral' } }
    case 'tick': {
      if (state.nonce == null || state.lastContactAt == null) return state
      const silent = event.now - state.lastContactAt
      if (silent >= PRESENTER_TIMERS.recoveryMs) return INITIAL_WALL_STATE
      if (silent >= PRESENTER_TIMERS.graceMs) {
        // BR-4: lost contact past the grace shows the neutral screen and drops patient content.
        if (state.content.kind === 'neutral' && state.linkLost) return state
        return { ...state, content: { kind: 'neutral' }, linkLost: true }
      }
      return state
    }
    default: {
      const exhaustive: never = event
      return exhaustive
    }
  }
}

/** What the wall reports back to the provider (AC-21). */
export function wallShowing(state: WallState): PresenterWallShowing {
  return state.content.kind === 'live'
    ? { kind: 'live', screenKey: state.content.screenKey, seq: state.content.seq }
    : { kind: 'neutral' }
}

/** The pairing marker appears only on a paired, neutral wall that has never gone live. */
export function shouldShowPairingMarker(state: WallState): boolean {
  return (
    state.nonce != null &&
    state.marker != null &&
    state.content.kind === 'neutral' &&
    !state.everLive
  )
}
