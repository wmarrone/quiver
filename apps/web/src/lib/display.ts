/** Em dash used when a human-readable label is unavailable. */
export const MISSING_LABEL = '—'

/** First non-empty trimmed candidate, or {@link MISSING_LABEL}. Never use entity slugs as labels. */
export function displayLabel(...candidates: Array<string | null | undefined>): string {
  for (const c of candidates) {
    if (c != null && c.trim() !== '') return c
  }
  return MISSING_LABEL
}
