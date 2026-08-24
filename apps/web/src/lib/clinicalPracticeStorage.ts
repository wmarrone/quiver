const STORAGE_PREFIX = 'quiver.clinicalPractice.v1:'

export function clinicalPracticeStorageKey(userSlug: string, hatOrgSlug: string): string {
  return `${STORAGE_PREFIX}${userSlug}:${hatOrgSlug}`
}

export function readClinicalPracticeSlug(userSlug: string, hatOrgSlug: string): string | null {
  try {
    const raw = sessionStorage.getItem(clinicalPracticeStorageKey(userSlug, hatOrgSlug))
    if (raw == null || raw.trim().length === 0) return null
    return raw.trim()
  } catch {
    return null
  }
}

export function writeClinicalPracticeSlug(
  userSlug: string,
  hatOrgSlug: string,
  practiceSlug: string,
): void {
  try {
    sessionStorage.setItem(clinicalPracticeStorageKey(userSlug, hatOrgSlug), practiceSlug)
  } catch {
    // sessionStorage may be unavailable (private mode quota) — in-memory state still works
  }
}

/** Clear every clinical-practice key in this tab. Use on 401 when the user slug may already be gone. */
export function clearAllClinicalPracticeStorage(): void {
  try {
    const toRemove: string[] = []
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i)
      if (k != null && k.startsWith(STORAGE_PREFIX)) toRemove.push(k)
    }
    for (const k of toRemove) sessionStorage.removeItem(k)
  } catch {
    // ignore
  }
}

/** Clear every clinical-practice key for this user (all hats). Call on logout and hat switch. */
export function clearClinicalPracticeStorageForUser(userSlug: string): void {
  try {
    const prefix = `${STORAGE_PREFIX}${userSlug}:`
    const toRemove: string[] = []
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i)
      if (k != null && k.startsWith(prefix)) toRemove.push(k)
    }
    for (const k of toRemove) sessionStorage.removeItem(k)
  } catch {
    // ignore
  }
}
