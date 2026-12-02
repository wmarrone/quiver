import { PRESENTER_STORAGE_KEY } from './presenterSettings'

/** Non-PHI handles kept so a reload can resume the same session (AC-60). */
export interface StoredHandles {
  slug: string
  nonce: string
  marker: string
  xOrgContext: string | null
  pagehideAt: number | null
}

export function readStored(): StoredHandles | null {
  try {
    const raw = window.sessionStorage.getItem(PRESENTER_STORAGE_KEY)
    if (raw == null) return null
    const v = JSON.parse(raw) as Partial<StoredHandles>
    if (typeof v.slug !== 'string' || typeof v.nonce !== 'string' || typeof v.marker !== 'string') {
      return null
    }
    return {
      slug: v.slug,
      nonce: v.nonce,
      marker: v.marker,
      xOrgContext: typeof v.xOrgContext === 'string' ? v.xOrgContext : null,
      pagehideAt: typeof v.pagehideAt === 'number' ? v.pagehideAt : null,
    }
  } catch {
    return null
  }
}

export function writeStored(v: StoredHandles | null): void {
  try {
    if (v == null) window.sessionStorage.removeItem(PRESENTER_STORAGE_KEY)
    else window.sessionStorage.setItem(PRESENTER_STORAGE_KEY, JSON.stringify(v))
  } catch {
    // Storage is a convenience for reloads. Without it the server still closes the session.
  }
}
