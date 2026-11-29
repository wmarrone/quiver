import type { PresentableScreen } from './contract'

/** C10: screens that apply to this visit type, in suggested order. */
export function suggestedOrder(
  presentable: readonly PresentableScreen[],
  appointmentTypeKey: string | null,
): PresentableScreen[] {
  return presentable.filter(
    (s) =>
      s.appliesTo.length === 0 ||
      (appointmentTypeKey != null && s.appliesTo.includes(appointmentTypeKey)),
  )
}

export type StepDirection = 'next' | 'previous'

/**
 * AC-22, AC-26: the screen `Next` or `Previous` would show, or null when the command is
 * unavailable. Never wraps around. When the live screen is outside the suggested order (or nothing
 * is live yet) the command moves to the nearest suggested screen in that direction (Flo-10).
 *
 * `presentable` is the full presentable list in order, so a live screen outside the suggested
 * order still has a place to measure from.
 */
export function stepScreen(
  presentable: readonly PresentableScreen[],
  appointmentTypeKey: string | null,
  liveKey: string | null,
  direction: StepDirection,
): PresentableScreen | null {
  const order = suggestedOrder(presentable, appointmentTypeKey)
  if (liveKey == null) {
    return direction === 'next' ? (order[0] ?? null) : null
  }
  const inOrderIndex = order.findIndex((s) => s.key === liveKey)
  if (inOrderIndex >= 0) {
    return order[direction === 'next' ? inOrderIndex + 1 : inOrderIndex - 1] ?? null
  }
  const live = presentable.find((s) => s.key === liveKey)
  if (live == null) {
    return direction === 'next' ? (order[0] ?? null) : null
  }
  const before = order.filter((s) => compare(s, live) < 0)
  const after = order.filter((s) => compare(s, live) > 0)
  return direction === 'next' ? (after[0] ?? null) : (before[before.length - 1] ?? null)
}

function compare(a: PresentableScreen, b: PresentableScreen): number {
  return a.sortOrder - b.sortOrder || a.key.localeCompare(b.key)
}
