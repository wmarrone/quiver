import { DEFAULT_KIOSK_IDLE_MS } from '@quiver/types'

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

export function kioskIdleMs(): number {
  return DEFAULT_KIOSK_IDLE_MS
}
