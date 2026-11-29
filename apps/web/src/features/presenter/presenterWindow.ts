import {
  CARE_PRESENTER_CLIENT_END_REASONS,
  type CarePresenterClientEndReason,
  type CarePresenterEndReason,
  type ProviderToWallMessage,
} from '@quiver/types'
import type { ProviderState } from '@quiver/care-presenter'
import { WALL_WINDOW_FEATURES, WALL_WINDOW_NAME } from './presenterSettings'

export const END_TIMEOUT_MS = 2_500
/** App-wide activity is noted at most this often, so typing does not re-render the tree. */
export const ACTIVITY_THROTTLE_MS = 1_000

const MARKER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CLIENT_REASONS: readonly string[] = CARE_PRESENTER_CLIENT_END_REASONS

export function isClientReason(
  reason: CarePresenterEndReason,
): reason is CarePresenterClientEndReason {
  return CLIENT_REASONS.includes(reason)
}

export function isOpenPhase(phase: ProviderState['phase']): boolean {
  return phase === 'waiting' || phase === 'paired' || phase === 'live' || phase === 'disconnected'
}

export function randomNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function randomMarker(): string {
  const bytes = new Uint8Array(4)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => MARKER_ALPHABET[b % MARKER_ALPHABET.length]).join('')
}

/** A window we just created is blank and same-origin. An existing wall is cross-origin. */
export function isBlankWindow(win: Window): boolean {
  try {
    return win.location.href === 'about:blank'
  } catch {
    return false
  }
}

export async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([
    p,
    new Promise<undefined>((resolve) => {
      setTimeout(() => resolve(undefined), ms)
    }),
  ])
}

export type OpenWall = (url: string, name: string, features: string) => Window | null

/** Opens the named wall window. Must run inside the click, before any await (AC-13). */
export function openNamedWall(openWindow: OpenWall | undefined): Window | null {
  const open =
    openWindow ??
    ((url: string, name: string, features: string) => window.open(url, name, features))
  return open('', WALL_WINDOW_NAME, WALL_WINDOW_FEATURES)
}

/** Exact target origin: a wall navigated elsewhere never receives patient information. */
export function postToWall(
  win: Window | null,
  message: ProviderToWallMessage,
  careOrigin: string,
): void {
  if (win == null || win.closed) return
  win.postMessage(message, careOrigin)
}
