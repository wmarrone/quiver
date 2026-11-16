import { SIGNATURE_RELATIONSHIPS } from '@quiver/types'

const RELATIONSHIPS = new Set<string>(SIGNATURE_RELATIONSHIPS)

/** True when a signature became complete, or its name or proxy changed after that. */
export function signatureAttestPayloadChanged(
  questions: readonly { id: string; type: string }[],
  previous: Record<string, unknown>,
  next: Record<string, unknown>,
): boolean {
  for (const question of questions) {
    if (question.type !== 'signature') continue
    const before = signatureCommit(previous[question.id])
    const after = signatureCommit(next[question.id])
    if (after == null) continue
    if (before !== after) return true
  }
  return false
}

function signatureCommit(answer: unknown): string | null {
  if (answer == null || typeof answer !== 'object') return null
  const value = answer as {
    accepted?: unknown
    typedName?: unknown
    proxy?: unknown
  }
  if (value.accepted !== true || typeof value.typedName !== 'string') return null
  const name = value.typedName.normalize('NFC').trim()
  if (name.length === 0) return null
  if (value.proxy != null && typeof value.proxy === 'object') {
    const relationship = (value.proxy as { relationship?: unknown }).relationship
    if (typeof relationship !== 'string' || !RELATIONSHIPS.has(relationship)) return null
  }
  return JSON.stringify({ name, proxy: value.proxy ?? null })
}
