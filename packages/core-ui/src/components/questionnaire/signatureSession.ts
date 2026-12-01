/** Drop consent and signature answers after the served documents change. */
export function answersAfterDocumentChange(
  answers: Record<string, unknown>,
  questionIds: readonly string[],
): Record<string, unknown> {
  const next = { ...answers }
  for (const id of questionIds) delete next[id]
  return next
}

export function signatureSeen(
  presentations: Record<string, Record<string, { versionNumber: number; contentHash: string }>>,
): Record<string, { version: number; contentHash: string }> {
  const seen: Record<string, { version: number; contentHash: string }> = {}
  for (const docs of Object.values(presentations)) {
    for (const [key, doc] of Object.entries(docs)) {
      seen[key] = { version: doc.versionNumber, contentHash: doc.contentHash }
    }
  }
  return seen
}
