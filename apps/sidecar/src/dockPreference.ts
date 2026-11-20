export const DOCK_PREFERENCE_KEY = 'quiver-sidecar-dock'

export type DockPreference = {
  edge: 'right' | 'bottom'
  size: number
  minimized: boolean
}

/**
 * Named key for the sidecar dock only. No key iteration.
 * Clinic identity is a different key, read elsewhere.
 */
export function dockPreferenceStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  return localStorage
}

export function readDockPreference(
  storage: Pick<Storage, 'getItem'> = dockPreferenceStorage(),
): DockPreference | null {
  let raw: string | null
  try {
    raw = storage.getItem(DOCK_PREFERENCE_KEY)
  } catch {
    return null
  }
  if (!raw) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    return null
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const record = parsed as Record<string, unknown>
  const edge = record.edge
  const size = record.size
  if (edge !== 'right' && edge !== 'bottom') return null
  if (typeof size !== 'number' || !Number.isFinite(size)) return null
  return { edge, size, minimized: record.minimized === true }
}

export function writeDockPreference(
  pref: DockPreference,
  storage: Pick<Storage, 'setItem'> = dockPreferenceStorage(),
): void {
  try {
    storage.setItem(
      DOCK_PREFERENCE_KEY,
      JSON.stringify({ edge: pref.edge, size: pref.size, minimized: pref.minimized }),
    )
  } catch {
    // A full or blocked store leaves the pane on its in-memory size.
  }
}
