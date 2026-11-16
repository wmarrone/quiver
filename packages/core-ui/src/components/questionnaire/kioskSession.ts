import { DEFAULT_KIOSK_IDLE_MS } from '@quiver/types'

export const KIOSK_ACTIVITY_GAP_MS = 30_000

let ended = false

export function markKioskSessionEnded(): void {
  ended = true
}

export function kioskSessionEnded(): boolean {
  return ended
}

export function resetKioskSessionEnded(): void {
  ended = false
}

/** A refetch must not call this. Only a user input does. */
export function kioskActivityDue(
  lastPingAt: number | null,
  now: number,
  gapMs = KIOSK_ACTIVITY_GAP_MS,
): boolean {
  return lastPingAt == null || now - lastPingAt >= gapMs
}

export function kioskIdleMs(): number {
  return DEFAULT_KIOSK_IDLE_MS
}
